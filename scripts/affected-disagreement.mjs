// `bun scripts/affected-disagreement.mjs <job>`: reports that a job failed on main that a pull request of the merged
// change would have skipped, so scripts/affected/rules.mjs misses a rule. CI runs it when such a job failed, with
// PULL_REQUEST_BASE set to the commit before the merge, and it fails as well, so its line is in the failed steps' log.
// affected-tests.mjs reports the test files it runs itself.
import { changedInCommits, pullRequestBase } from './affected/changes.mjs'
import { reportDisagreement } from './affected/disagreement.mjs'

const [job] = process.argv.slice(2)
const base = pullRequestBase()
if (!job || !base) throw new Error('Usage: PULL_REQUEST_BASE=<commit> bun scripts/affected-disagreement.mjs <job>')

reportDisagreement(job, changedInCommits(base))
process.exitCode = 1
