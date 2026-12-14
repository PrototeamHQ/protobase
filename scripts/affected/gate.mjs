import { appendFileSync } from 'node:fs'
import { checkBase, pullRequestBase } from './changes.mjs'

/**
 * Why a job runs, or undefined when it is skipped, and whether a pull request of the same change would skip it.
 * `reasonSince(base)` says why the changes since `base` need the job, or undefined when they do not. `always` is a
 * reason to run it whatever changed, which no pull request has.
 */
export const decide = async (reasonSince, { base, pullRequestBase, always }) => {
  if (base) return { why: always ?? (await reasonSince(base)), pullRequestSkips: false }
  const pullRequestSkips = pullRequestBase ? !(await reasonSince(pullRequestBase)) : false
  return { why: always ?? 'CHECK_BASE is not set', pullRequestSkips }
}

/**
 * Decides whether the CI job that runs `what` must run: with CHECK_BASE set to a commit, when the changes since then
 * need it, and without it always. It prints why, and writes run=true or run=false to $GITHUB_OUTPUT. On main, where
 * everything runs, PULL_REQUEST_BASE names the commit before the merge: pull_request_skips=true then says a pull
 * request of that change would have skipped the job (scripts/affected-disagreement.mjs).
 */
export const gate = async (what, reasonSince, always) => {
  const { why, pullRequestSkips } = await decide(reasonSince, { base: checkBase(), pullRequestBase: pullRequestBase(), always })
  console.log(why ? `Running ${what}: ${why}` : `Skipping ${what}: nothing it depends on changed`)
  if (pullRequestSkips) console.log(`A pull request of this change would skip ${what}`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${Boolean(why)}\npull_request_skips=${pullRequestSkips}\n`)
}
