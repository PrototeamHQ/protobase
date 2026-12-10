// Whether a commit on main is a pull request's squash merge whose head holds the very same tree, and whose checks all
// passed on that head: the pull request's checks then ran on exactly the code main now holds, so the release skips
// them. A pull request merged while behind main holds another tree, and a push without a pull request has no checks,
// so both are checked on main first.
//
// A pull request's checks run on its head merged into its base as the base stood then, not on the head alone. When the
// head holds main's previous commit, every base main had before it is already in the head, so that merge holds the
// head's tree. That holds only for a base on main: a pull request whose base was ever changed, such as one moved from
// production to main without a new push, may have passed on another branch, so it is checked on main. So is a head
// any other pull request holds, now or as an earlier head, such as one stacked on it, as the runs of a head do not say
// which pull request started them.
//
// The checks are read per workflow, as the Actions runs of the head's pull request events, not as single check runs: a
// workflow run a newer one replaced, such as the upgrade check an edited title starts again, stays on the head as a
// cancelled check run, while the newest run of each workflow says how the head fared.
import type { Api } from '../release-speed/github'

interface Pull {
  number: number
  merge_commit_sha: string | null
  head: { sha: string }
}

interface Run {
  id: number
  path: string
  status: string
  conclusion: string | null
}

// The workflow every pull request runs; a head without its run was never tested.
export const ciWorkflow = '.github/workflows/ci.yml'

const passed = (run: Run) => run.status === 'completed' && ['success', 'skipped', 'neutral'].includes(run.conclusion ?? '')

// The newest run of each workflow, by run id, which grows with every new run.
const newestPerWorkflow = (runs: Run[]) => {
  const newest = new Map<string, Run>()
  for (const run of runs) {
    const known = newest.get(run.path)
    if (!known || run.id > known.id) newest.set(run.path, run)
  }
  return [...newest.values()]
}

/** The number of times a pull request's base branch was changed. */
export type BaseChanges = (pull: number) => number

/** Whether `sha`, whose tree is `tree` and whose parent on main is `parent`, was tested as a pull request's head. */
export const testedMerge = (sha: string, parent: string, tree: string, get: Api, baseChanges: BaseChanges) => {
  const pull = get<Pull[]>(`commits/${sha}/pulls`).find((candidate) => candidate.merge_commit_sha === sha)
  if (!pull) return { tested: false, reason: `No pull request was merged as ${sha}` }

  const head = pull.head.sha
  const headTree = get<{ tree: { sha: string } }>(`git/commits/${head}`).tree.sha
  if (headTree !== tree) return { tested: false, reason: `Pull request #${pull.number}'s head ${head} holds another tree than ${sha}: it was behind main` }
  // `ahead` or `identical`: the head holds main's previous commit.
  const { status } = get<{ status: string }>(`compare/${parent}...${head}?per_page=1`)
  if (status !== 'ahead' && status !== 'identical') return { tested: false, reason: `Pull request #${pull.number}'s head ${head} does not hold main's previous commit ${parent}` }
  if (baseChanges(pull.number) > 0) return { tested: false, reason: `Pull request #${pull.number}'s base branch was changed` }
  // Any other pull request, so a full page needs no next one.
  const others = get<Pull[]>(`commits/${head}/pulls?per_page=100`).filter((other) => other.number !== pull.number)
  if (others.length > 0) return { tested: false, reason: `Pull request #${pull.number}'s head ${head} is also in #${others[0]!.number}` }

  const { total_count: total, workflow_runs: runs } = get<{ total_count: number; workflow_runs: Run[] }>(
    `actions/runs?head_sha=${head}&event=pull_request&per_page=100`,
  )
  if (total > runs.length) return { tested: false, reason: `Pull request #${pull.number}'s head ${head} has more workflow runs than one page holds` }
  const newest = newestPerWorkflow(runs)
  if (!newest.some((run) => run.path === ciWorkflow)) return { tested: false, reason: `Pull request #${pull.number}'s head ${head} has no ${ciWorkflow} run` }
  const failed = newest.filter((run) => !passed(run))
  if (failed.length > 0) {
    const names = failed.map((run) => `${run.path} (${run.conclusion ?? run.status})`).join(', ')
    return { tested: false, reason: `Pull request #${pull.number}'s head ${head} did not pass ${names}` }
  }
  return { tested: true, reason: `Pull request #${pull.number}'s head ${head} holds the same tree as ${sha} and passed its checks` }
}
