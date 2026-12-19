import { describe, expect, it } from 'vitest'
import { Action, Page } from './blocks'
import { structureProblems } from './check-structure'
import { StepUp } from './step-up'

describe('StepUp', () => {
  it('holds any blocks, with how recent the confirmation must be', () => {
    expect(structureProblems(Page({ title: 'x', children: StepUp({ children: Action({ name: 'rotate', resource: 'keys' }) }) }))).toEqual([])
    expect(structureProblems(Page({ title: 'x', children: StepUp({ minutes: 30, children: [] }) }))).toEqual([])
  })

  it('refuses minutes over a day', () => {
    expect(structureProblems(Page({ title: 'x', children: StepUp({ minutes: 2000, children: [] }) }))).toEqual(['<Page> › <StepUp>: "minutes" is how recent the confirmation must be, at most 1440, a day'])
  })
})
