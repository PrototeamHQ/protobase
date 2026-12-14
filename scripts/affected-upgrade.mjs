// Says whether a change needs the upgrade check: with CHECK_BASE set to a commit, when a file changed since then is one
// it runs or reads (`upgradeCheck` in scripts/affected/rules.mjs) or one every test depends on; without CHECK_BASE,
// always (scripts/affected/gate.mjs).
import { absolute, changedSince, everythingReason, matches, printGroup, trackedFiles } from './affected/changes.mjs'
import { gate } from './affected/gate.mjs'
import { openGraph, showWay } from './affected/related.mjs'
import { upgradeCheck } from './affected/rules.mjs'

// Why the upgrade check runs, or undefined when nothing it runs or reads changed.
const reasonSince = async (base) => {
  const changed = changedSince(base)
  printGroup(`${changed.length} files changed since ${base}`, changed)
  const everything = everythingReason(changed)
  if (everything) return everything
  const read = changed.find((file) => matches(file, upgradeCheck.reads))
  if (read) return `${read} changed`
  const graph = await openGraph(changed)
  const way = await graph.wayOf({ loads: [], starts: trackedFiles(upgradeCheck.starts).map(absolute), reads: [] })
  await graph.close()
  return way && `${showWay(way)} changed`
}

await gate('the upgrade check', reasonSince)
