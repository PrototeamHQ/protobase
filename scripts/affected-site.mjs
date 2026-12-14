// Says whether a change needs the documentation site and Storybook built and checked: with CHECK_BASE set to a
// commit, when a file changed since then is one they are built from (`site` in scripts/affected/rules.mjs) or one every
// test depends on; without CHECK_BASE, always (scripts/affected/gate.mjs).
import { changedSince, everythingReason, matches, printGroup, trackedFiles, absolute } from './affected/changes.mjs'
import { gate } from './affected/gate.mjs'
import { openGraph, showWay } from './affected/related.mjs'
import { site } from './affected/rules.mjs'

// Why the site runs, or undefined when nothing it is built from changed.
const reasonSince = async (base) => {
  const changed = changedSince(base)
  printGroup(`${changed.length} files changed since ${base}`, changed)
  const everything = everythingReason(changed)
  if (everything) return everything
  const read = changed.find((file) => matches(file, site.reads))
  if (read) return `${read} changed`
  const graph = await openGraph(changed)
  const way = await graph.wayOf({ loads: trackedFiles(site.loads).map(absolute), starts: [], reads: [] })
  await graph.close()
  return way && `${showWay(way)} changed`
}

await gate('the checks of the site and Storybook', reasonSince)
