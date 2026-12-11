import { describe, expect, it } from 'vitest'
import type { Api } from '../release-speed/github'
import { ciWorkflow, testedMerge } from './tested-merge'

const sha = 'main-sha'
const parent = 'parent-sha'
const tree = 'main-tree'
const head = 'head-sha'

type Run = { id: number; path: string; status: string; conclusion: string | null; head_branch: string; head_repository: { full_name: string } }

const run = (id: number, path: string, conclusion: string | null, status = 'completed', branch = 'feature'): Run => ({
  id,
  path,
  status,
  conclusion,
  head_branch: branch,
  head_repository: { full_name: 'owner/repo' },
})

const pullHead = { sha: head, ref: 'feature', label: 'owner:feature', repo: { full_name: 'owner/repo' } }
const merged = { number: 7, merge_commit_sha: sha, head: pullHead }

// An API with the pull requests of `sha`, the head commit's tree, how the head compares with `parent` and the head's
// pull request workflow runs.
const github = ({
  pulls,
  headTree = tree,
  compared = 'ahead',
  branchPulls = [merged],
  runs = [],
  total = runs.length,
}: {
  pulls: unknown[]
  headTree?: string
  compared?: string
  branchPulls?: unknown[]
  runs?: Run[]
  total?: number
}) =>
  ((requested: string) => {
    if (requested === `commits/${sha}/pulls`) return pulls
    if (requested === `git/commits/${head}`) return { tree: { sha: headTree } }
    if (requested === `compare/${parent}...${head}?per_page=1`) return { status: compared }
    if (requested === `pulls?head=owner%3Afeature&state=all&per_page=100`) return branchPulls
    if (requested === `actions/runs?head_sha=${head}&event=pull_request&per_page=100`) return { total_count: total, workflow_runs: runs }
    throw new Error(`Unexpected path ${requested}`)
  }) as Api

const unchanged = () => 0
const green = [run(3, '.github/workflows/upgrade.yml', 'success'), run(2, ciWorkflow, 'success'), run(1, '.github/workflows/pr-title.yml', 'skipped')]

describe('testedMerge', () => {
  it('skips the checks for a pull request whose head holds the same tree and passed', () => {
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: green }), unchanged)).toEqual({
      tested: true,
      reason: `Pull request #7's head ${head} holds the same tree as ${sha} and passed its checks`,
    })
  })

  it('runs the checks for a pull request whose head holds another tree', () => {
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], headTree: 'other-tree', runs: green }), unchanged)).toEqual({
      tested: false,
      reason: `Pull request #7's head ${head} holds another tree than ${sha}: it was behind main`,
    })
  })

  it('runs the checks for a push without a pull request', () => {
    expect(testedMerge(sha, parent, tree, github({ pulls: [] }), unchanged).tested).toBe(false)
  })

  it('takes only the pull request merged as the commit', () => {
    const other = { number: 8, merge_commit_sha: 'other-sha', head: pullHead }
    expect(testedMerge(sha, parent, tree, github({ pulls: [other] }), unchanged).tested).toBe(false)
  })

  it("runs the checks when the head does not hold main's previous commit, as its checks merged it into another base", () => {
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], compared: 'diverged', runs: green }), unchanged)).toEqual({
      tested: false,
      reason: `Pull request #7's head ${head} does not hold main's previous commit ${parent}`,
    })
  })

  it('runs the checks for a pull request whose base branch was changed, as its checks may have run on the old base', () => {
    const baseChanges = (pull: number) => (pull === 7 ? 1 : 0)
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: green }), baseChanges)).toEqual({
      tested: false,
      reason: `Pull request #7's base branch was changed`,
    })
  })

  it('runs the checks when the branch ever had another pull request, open, merged or closed', () => {
    const closed = { number: 9, merge_commit_sha: null, head: pullHead }
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], branchPulls: [closed, merged], runs: green }), unchanged)).toEqual({
      tested: false,
      reason: `Pull request #7's branch owner:feature also had #9`,
    })
  })

  it("counts only the runs of the pull request's own branch, as another branch can push the same head", () => {
    const elsewhere = [run(9, ciWorkflow, 'failure', 'completed', 'other'), ...green]
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: elsewhere }), unchanged).tested).toBe(true)
    const onlyElsewhere = [run(9, ciWorkflow, 'success', 'completed', 'other')]
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: onlyElsewhere }), unchanged).tested).toBe(false)
  })

  it('runs the checks when a workflow failed or is still running', () => {
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: [...green, run(4, '.github/workflows/check-action.yml', 'failure')] }), unchanged)).toEqual({
      tested: false,
      reason: `Pull request #7's head ${head} did not pass .github/workflows/check-action.yml (failure)`,
    })
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: [...green, run(4, '.github/workflows/check-action.yml', null, 'in_progress')] }), unchanged).tested).toBe(false)
  })

  it('judges each workflow by its newest run, so a run a newer one replaced does not count', () => {
    const replaced = [run(5, '.github/workflows/upgrade.yml', 'success'), run(4, '.github/workflows/upgrade.yml', 'cancelled'), run(2, ciWorkflow, 'success')]
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: replaced }), unchanged).tested).toBe(true)
    const newerFailed = [run(4, '.github/workflows/upgrade.yml', 'failure'), run(5, '.github/workflows/upgrade.yml', 'success'), run(6, ciWorkflow, 'failure')]
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: newerFailed }), unchanged).tested).toBe(false)
  })

  it('runs the checks when the head has no ci run', () => {
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: [run(1, '.github/workflows/pr-title.yml', 'success')] }), unchanged).tested).toBe(false)
  })

  it('runs the checks when the runs do not fit one page', () => {
    expect(testedMerge(sha, parent, tree, github({ pulls: [merged], runs: green, total: 101 }), unchanged).tested).toBe(false)
  })
})
