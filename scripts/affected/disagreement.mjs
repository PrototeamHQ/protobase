import { appendFileSync } from 'node:fs'

// What every report starts with, so the disagreements can be found and counted (docs/ci.md).
export const marker = 'affected-selection disagreement:'

export const disagreement = (failed, changed) =>
  `${marker} ${failed} failed on main, but a pull request of this change would have skipped it. Changed files: ${changed.join(', ')}`

// A workflow command ends at a line break and reads % as the start of an escape.
const escaped = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')

/** Reports that `failed`, a job or its test files, failed on main where a pull request would have skipped it. */
export const reportDisagreement = (failed, changed) => {
  const message = disagreement(failed, changed)
  console.log(`::error::${escaped(message)}`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${message}\n`)
}

/**
 * The specs of `skipped`, the test files a pull request would have skipped, that failed in a run of every test: a test
 * of theirs failed, or an error outside a test names their file.
 */
export const missedFailures = (skipped, { testModules, unhandledErrors }) => {
  const key = ({ project, moduleId }) => `${project.name}:${moduleId}`
  const failed = new Set(testModules.filter((module) => !module.ok()).map(key))
  const erred = new Set(unhandledErrors.map((error) => error.VITEST_TEST_PATH))
  return skipped.filter((spec) => failed.has(key(spec)) || erred.has(spec.moduleId))
}
