import path from 'node:path'
import { BaseSequencer } from 'vitest/node'
import { defaultWeight, testWeights } from './test-weights.mjs'

// Vitest's own sharding splits the files by a hash of their path, which ignores how long each takes, so the slowest
// files can all land on one CI leg. This one hands each file, heaviest first, to the leg with the least weight so far,
// and starts the heaviest files of a run first so none of them is left to end it. The weights are a fixed list
// (test-weights.mjs), so a leg's files follow from the code alone.

/** The leg's part of `files`: heaviest first, each to the lightest leg so far, the first of equally light legs. */
export const splitByWeight = (files, { index, count }, weightOf) => {
  const legs = Array.from({ length: count }, () => ({ weight: 0, files: [] }))
  const heaviestFirst = [...files].sort((a, b) => weightOf(b) - weightOf(a) || (a.moduleId < b.moduleId ? -1 : a.moduleId > b.moduleId ? 1 : 0))
  for (const file of heaviestFirst) {
    const lightest = legs.reduce((min, leg) => (leg.weight < min.weight ? leg : min))
    lightest.weight += weightOf(file)
    lightest.files.push(file)
  }
  return legs[index - 1].files
}

// Vitest's order of runs, which the weights never change: projects in their group order and by name, isolated ones
// first.
const runOrder = (a, b) =>
  a.project.config.sequence.groupOrder - b.project.config.sequence.groupOrder ||
  (a.project.name < b.project.name ? -1 : a.project.name > b.project.name ? 1 : 0) ||
  Number(!a.project.config.isolate) - Number(!b.project.config.isolate)

export class WeightedSequencer extends BaseSequencer {
  weightOf = (spec) => testWeights[path.relative(this.ctx.config.root, spec.moduleId)] ?? defaultWeight

  async shard(files) {
    return splitByWeight(files, this.ctx.config.shard, this.weightOf)
  }

  async sort(files) {
    // A stable sort, so files of equal weight keep Vitest's order.
    return (await super.sort(files)).sort((a, b) => runOrder(a, b) || this.weightOf(b) - this.weightOf(a))
  }
}
