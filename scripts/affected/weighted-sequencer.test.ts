import type { TestSpecification, Vitest } from 'vitest/node'
import { describe, expect, it } from 'vitest'
import { splitByWeight, WeightedSequencer } from './weighted-sequencer.mjs'

const root = '/repo'
const spec = (file: string, project = 'integration', groupOrder = 1, isolate = true) =>
  ({ moduleId: `${root}/${file}`, project: { name: project, config: { sequence: { groupOrder }, isolate } } }) as unknown as TestSpecification
const ids = (specs: TestSpecification[]) => specs.map((one) => one.moduleId.slice(root.length + 1))
const sequencer = (index = 1) => new WeightedSequencer({ config: { root, shard: { index, count: 2 } }, cache: { getFileTestResults: () => undefined, getFileStats: () => undefined } } as unknown as Vitest)

describe('splitByWeight', () => {
  const weights: Record<string, number> = { a: 50, b: 40, c: 30, d: 20 }
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => ({ moduleId: name }))
  const weightOf = (file: { moduleId: string }) => weights[file.moduleId] ?? 3

  it('hands each file, heaviest first, to the leg with the least weight so far', () => {
    const legs = [1, 2].map((index) => splitByWeight(files, { index, count: 2 }, weightOf).map((file) => file.moduleId))
    expect(legs).toEqual([['a', 'd', 'e', 'g'], ['b', 'c', 'f']])
  })

  it('puts each file in exactly one leg whatever order the files come in', () => {
    const legs = [1, 2, 3].map((index) => splitByWeight([...files].reverse(), { index, count: 3 }, weightOf).map((file) => file.moduleId))
    expect(legs.flat().sort()).toEqual(files.map((file) => file.moduleId))
    expect(legs).toEqual([1, 2, 3].map((index) => splitByWeight(files, { index, count: 3 }, weightOf).map((file) => file.moduleId)))
  })

  it('gives every leg nothing when nothing is selected', () => {
    expect(splitByWeight([], { index: 1, count: 2 }, weightOf)).toEqual([])
  })
})

describe('WeightedSequencer', () => {
  it("weighs a file by its path from the root, by the committed list, and others by the default", async () => {
    const files = [spec('small.test.ts'), spec('tests/smoke/erp-bundle.test.ts'), spec('packages/cli/tests/build/deploy-bundle.test.ts')]
    expect(ids(await sequencer(1).shard(files))).toEqual(['tests/smoke/erp-bundle.test.ts'])
    expect(ids(await sequencer(2).shard(files))).toEqual(['packages/cli/tests/build/deploy-bundle.test.ts', 'small.test.ts'])
  })

  it('starts the heaviest files of each run first, and keeps the runs in their group order', async () => {
    const files = [spec('small.test.ts'), spec('unit.test.ts', 'unit', 0, false), spec('tests/smoke/erp-bundle.test.ts'), spec('tests/e2e/one-frame.test.ts', 'e2e', 0)]
    expect(ids(await sequencer().sort(files))).toEqual(['tests/e2e/one-frame.test.ts', 'unit.test.ts', 'tests/smoke/erp-bundle.test.ts', 'small.test.ts'])
  })
})
