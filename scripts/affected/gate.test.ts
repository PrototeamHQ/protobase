import { describe, expect, it } from 'vitest'
import { decide } from './gate.mjs'

const reached = async (base: string) => `file.ts changed since ${base}`
const notReached = () => undefined

describe('whether a gated job runs', () => {
  it('runs a pull request only when its changes need the job', async () => {
    expect(await decide(reached, { base: 'base' })).toEqual({ why: 'file.ts changed since base', pullRequestSkips: false })
    expect(await decide(notReached, { base: 'base' })).toEqual({ why: undefined, pullRequestSkips: false })
  })

  it('runs everything without a base, as by hand and weekly', async () => {
    expect(await decide(notReached, {})).toEqual({ why: 'CHECK_BASE is not set', pullRequestSkips: false })
  })

  it('runs everything on main and says whether a pull request of the merged change would skip the job', async () => {
    expect(await decide(notReached, { pullRequestBase: 'parent' })).toEqual({ why: 'CHECK_BASE is not set', pullRequestSkips: true })
    expect(await decide(reached, { pullRequestBase: 'parent' })).toEqual({ why: 'CHECK_BASE is not set', pullRequestSkips: false })
  })

  it('does not take a reason to run whatever changed for one a pull request has', async () => {
    const always = 'a release runs it whatever changed'
    expect(await decide(notReached, { pullRequestBase: 'parent', always })).toEqual({ why: always, pullRequestSkips: true })
    expect(await decide(notReached, { base: 'base', always })).toEqual({ why: always, pullRequestSkips: false })
  })
})
