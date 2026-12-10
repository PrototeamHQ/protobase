import { describe, expect, it } from 'vitest'
import type { Api } from '../release-speed/github'
import { ciWorkflow, testedMerge } from './tested-merge'

const sha = 'main-sha'
const tree = 'main-tree'
const head = 'head-sha'

type Run = { id: number; path: string; status: string; conclusion: string | null }

const run = (id: number, path: string, conclusion: string | null, status = 'completed'): Run => ({ id, path, status, conclusion })

// An API with the pull requests of `sha`, the head commit's tree and the head's pull request workflow runs.
const github = ({ pulls, headTree = tree, runs = [], total = runs.length }: { pulls: unknown[]; headTree?: string; runs?: Run[]; total?: number }) =>
  ((requested: string) => {
    if (requested === `commits/${sha}/pulls`) return pulls
    if (requested === `git/commits/${head}`) return { tree: { sha: headTree } }
    if (requested === `actions/runs?head_sha=${head}&event=pull_request&per_page=100`) return { total_count: total, workflow_runs: runs }
    throw new Error(`Unexpected path ${requested}`)
  }) as Api

const merged = { number: 7, merge_commit_sha: sha, head: { sha: head } }
const green = [run(3, '.github/workflows/upgrade.yml', 'success'), run(2, ciWorkflow, 'success'), run(1, '.github/workflows/pr-title.yml', 'skipped')]

describe('testedMerge', () => {
  it('skips the checks for a pull request whose head holds the same tree and passed', () => {
    expect(testedMerge(sha, tree, github({ pulls: [merged], runs: green }))).toEqual({
      tested: true,
      reason: `Pull request #7's head ${head} holds the same tree as ${sha} and passed its checks`,
    })
  })

  it('runs the checks for a pull request whose head holds another tree', () => {
    expect(testedMerge(sha, tree, github({ pulls: [merged], headTree: 'other-tree', runs: green }))).toEqual({
      tested: false,
      reason: `Pull request #7's head ${head} holds another tree than ${sha}: it was behind main`,
    })
  })

  it('runs the checks for a push without a pull request', () => {
    expect(testedMerge(sha, tree, github({ pulls: [] })).tested).toBe(false)
  })

  it('takes only the pull request merged as the commit', () => {
    const other = { number: 8, merge_commit_sha: 'other-sha', head: { sha: head } }
    expect(testedMerge(sha, tree, github({ pulls: [other] })).tested).toBe(false)
  })

  it('runs the checks when a workflow failed or is still running', () => {
    expect(testedMerge(sha, tree, github({ pulls: [merged], runs: [...green, run(4, '.github/workflows/check-action.yml', 'failure')] }))).toEqual({
      tested: false,
      reason: `Pull request #7's head ${head} did not pass .github/workflows/check-action.yml (failure)`,
    })
    expect(testedMerge(sha, tree, github({ pulls: [merged], runs: [...green, run(4, '.github/workflows/check-action.yml', null, 'in_progress')] })).tested).toBe(false)
  })

  it('judges each workflow by its newest run, so a run a newer one replaced does not count', () => {
    const replaced = [run(5, '.github/workflows/upgrade.yml', 'success'), run(4, '.github/workflows/upgrade.yml', 'cancelled'), run(2, ciWorkflow, 'success')]
    expect(testedMerge(sha, tree, github({ pulls: [merged], runs: replaced })).tested).toBe(true)
    const newerFailed = [run(4, '.github/workflows/upgrade.yml', 'failure'), run(5, '.github/workflows/upgrade.yml', 'success'), run(6, ciWorkflow, 'failure')]
    expect(testedMerge(sha, tree, github({ pulls: [merged], runs: newerFailed })).tested).toBe(false)
  })

  it('runs the checks when the head has no ci run', () => {
    expect(testedMerge(sha, tree, github({ pulls: [merged], runs: [run(1, '.github/workflows/pr-title.yml', 'success')] })).tested).toBe(false)
  })

  it('runs the checks when the runs do not fit one page', () => {
    expect(testedMerge(sha, tree, github({ pulls: [merged], runs: green, total: 101 })).tested).toBe(false)
  })
})
