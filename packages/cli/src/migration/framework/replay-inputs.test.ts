import { describe, expect, it } from 'vitest'
import { noInput } from '@protobase/server/internal'
import { authDifference } from '../snapshot/auth-difference'
import { authOf, testOrganizations } from '../snapshot/project-fixture'
import type { Snapshot } from '../snapshot/snapshot-file'
import { recordedOff, replayedModules, rowDecisions, sameDecisions } from './replay-inputs'

// A snapshot of a store with organizations and personal access tokens on, as `protobase migration` records it.
const storeWith = (): Snapshot => {
  const { model } = authDifference(undefined, authOf({ organizations: { enabled: true }, personalAccessTokens: { prefix: 'app_' } }, true))
  const decisions = { modules: { kept: [], archived: [] }, organizations: { everOn: true, defaultOrganization: null } }
  return { format: 1, protobaseVersion: '1.0.0', endsAt: { id: 'first' }, modelHash: 'hash', model: { auth: model! }, decisions, physical: {} }
}

const kept = (module: 'organizations' | 'personal_access_tokens', off?: { choice: 'archive' | 'delete'; file: string }) => ({ module, step: 1, tables: {}, ...(off && { off: { ...off, columns: [] } }) })

describe('rowDecisions', () => {
  it("takes the snapshot's decisions for a row that records none, but for the modules the row has on", () => {
    const before = storeWith()
    const committed = { ...before, decisions: { ...before.decisions, modules: { kept: [kept('organizations'), kept('personal_access_tokens')], archived: [] } } }
    const { auth } = before.model
    delete auth!.modules.personal_access_tokens
    expect(rowDecisions(before.model, committed).modules.kept.map(({ module }) => module)).toEqual(['personal_access_tokens'])
  })
})

describe('recordedOff', () => {
  it('gives each module the config turns off the choice the snapshot recorded for it, with the change that did', () => {
    const before = storeWith()
    const committed = { ...before, endsAt: { id: 'third' }, decisions: { ...before.decisions, modules: { kept: [kept('organizations', { choice: 'archive', file: 'second' }), kept('personal_access_tokens')], archived: [] } } }
    expect(recordedOff(committed, before, authOf({}, false))).toEqual({
      organizations: { choice: 'archive', file: 'second', kept: kept('organizations', { choice: 'archive', file: 'second' }) },
      personal_access_tokens: { choice: 'keep', file: 'third', kept: kept('personal_access_tokens') },
    })
    expect(recordedOff(undefined, before, authOf({}, false))).toBeUndefined()
  })

  it('keeps each module as the change that turned it off kept it, with the columns it retired, which a later one names no more', () => {
    const before = storeWith()
    // Organizations archived while personal access tokens stay on, whose table has a column of theirs; then tokens too.
    const tokensOnly = { ...authOf({ personalAccessTokens: { prefix: 'app_' } }, false), organizations: testOrganizations }
    const neither = { ...authOf({}, false), organizations: testOrganizations }
    const first = authDifference(before, tokensOnly, 'archive', 'second')
    const second = { ...before, endsAt: { id: 'second' }, model: { auth: first.model }, decisions: { ...before.decisions, modules: { kept: first.kept, archived: [] } } }
    const last = authDifference(second, neither, 'archive', 'third')
    const committed = { ...second, endsAt: { id: 'third' }, model: { auth: last.model }, decisions: { ...second.decisions, modules: { kept: last.kept, archived: [] } } }

    const replayed = authDifference(before, neither, recordedOff(committed, before, neither), 'third')
    expect(replayed.kept).toEqual(committed.decisions.modules.kept)
  })
})

describe('replayedModules', () => {
  it('adds the modules the snapshot keeps that the config no longer needs, when the database lacks them', () => {
    const committed = { ...storeWith(), model: { modules: { jobs: { lastStep: 1, replaceables: { functions: 5 } } } } }
    expect(replayedModules({ limits: noInput }, committed, undefined)).toEqual({ limits: noInput, jobs: { names: {}, resources: {} } })
    expect(replayedModules({ limits: noInput }, committed, committed)).toEqual({ limits: noInput })
  })
})

describe('sameDecisions', () => {
  it('holds the database only to the modules it knows', () => {
    const committed = { ...storeWith().decisions, modules: { kept: [kept('organizations')], archived: [] } }
    const fresh = { ...committed, modules: { kept: [], archived: [] } }
    expect(sameDecisions(fresh, committed, undefined, [])).toBe(true)
    expect(sameDecisions(fresh, committed, storeWith(), [])).toBe(false)
    expect(sameDecisions(fresh, { ...committed, organizations: { everOn: false, defaultOrganization: null } }, undefined, [])).toBe(false)
  })
})
