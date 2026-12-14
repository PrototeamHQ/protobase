import { describe, expect, it } from 'vitest'
import { disagreement, missedFailures } from './disagreement.mjs'

const unit = { name: 'unit' }
const spec = (moduleId: string, project = unit) => ({ project, moduleId })
const module = (moduleId: string, passed: boolean, project = unit) => ({ ...spec(moduleId, project), ok: () => passed })

describe('the disagreements of main with the selection', () => {
  it('starts with the text they are counted by and names the job and the changed files', () => {
    expect(disagreement('storybook 1/2', ['a.ts', 'b.css'])).toBe(
      'affected-selection disagreement: storybook 1/2 failed on main, but a pull request of this change would have skipped it. Changed files: a.ts, b.css',
    )
  })

  it('takes the failed test files a pull request would have skipped, and no other', () => {
    const run = { testModules: [module('/a', false), module('/b', true), module('/selected', false)], unhandledErrors: [] }
    expect(missedFailures([spec('/a'), spec('/b')], run)).toEqual([spec('/a')])
  })

  it('tells the same file in two projects apart', () => {
    const isolated = { name: 'unit-isolated' }
    const run = { testModules: [module('/a', true), module('/a', false, isolated)], unhandledErrors: [] }
    expect(missedFailures([spec('/a'), spec('/a', isolated)], run)).toEqual([spec('/a', isolated)])
  })

  it('takes a file whose error outside a test failed the run', () => {
    const run = { testModules: [module('/a', true)], unhandledErrors: [{ VITEST_TEST_PATH: '/a' }, {}] }
    expect(missedFailures([spec('/a'), spec('/b')], run)).toEqual([spec('/a')])
  })
})
