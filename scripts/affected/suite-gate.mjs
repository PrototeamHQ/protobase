import { changedSince, matches, printGroup } from './changes.mjs'
import { gate } from './gate.mjs'
import { runEverything } from './rules.mjs'

// Says whether a CI job that runs one suite must run, as scripts/affected/gate.mjs says: when a changed file is one the
// suite depends on (`dependsOn`, globs) or one every test depends on, or when `forced` gives another reason the change
// needs it. `always` is a reason to run it whatever changed.
export const gateSuite = (suite, dependsOn, { forced, always } = {}) =>
  gate(
    suite,
    (base) => {
      if (forced) return forced
      const changed = changedSince(base)
      printGroup(`${changed.length} files changed since ${base}`, changed)
      const file = changed.find((file) => matches(file, [...runEverything, ...dependsOn]))
      return file && `${file} changed`
    },
    always,
  )
