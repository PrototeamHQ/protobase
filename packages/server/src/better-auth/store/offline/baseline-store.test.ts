import { describe, expect, it } from 'vitest'
import { resolveNames } from '../../names/resolve-names'
import { allModules } from '../../names/modules-on'
import type { AppliedStep } from '../step-record'
import { moduleSteps } from '../steps'
import { baselineStore, recordedSteps, type LiveStore } from './baseline-store'
import { settingsStoreNames } from './settings-names'
import { latestSteps } from './store-model'

// Every feature with tables of its own on, so every module is.
const names = settingsStoreNames({ organizations: { enabled: true }, mcp: true, personalAccessTokens: { prefix: 'app_' }, personalMail: ['gmail'], signInDevices: true })
// Every part of every step up to number `last` of its module.
const stepsTo = (last: number): AppliedStep[] =>
  allModules.flatMap((module) => moduleSteps[module].filter(({ step }) => step <= last).flatMap(({ step, adds }) => [module, ...allModules.filter((target) => adds?.[target])].map((target) => ({ module, step, target }))))
const everyStep = stepsTo(Infinity)

// A store with every table and column of every module, recording the parts `applied`.
const liveStore = (applied = everyStep, userKind = 'r'): LiveStore => ({
  applied,
  relations: Object.fromEntries(
    Object.values(resolveNames({ schema: 'auth', modules: allModules }).tables).map((table) => [table.name, { kind: table.internal === 'user' ? userKind : 'r', columns: Object.values(table.columns).map(({ name }) => name) }]),
  ),
})

describe('recordedSteps', () => {
  it('refuses a step this Protobase does not ship, rather than stopping before it', () => {
    expect(() => recordedSteps([...everyStep, { module: 'auth', step: 11, target: 'auth' }])).toThrow('The auth store records step 11 of auth, which this version of Protobase does not ship; upgrade Protobase')
  })

  it('puts each module at the last step the store recorded', () => {
    expect(recordedSteps(stepsTo(1))).toEqual(Object.fromEntries(allModules.map((module) => [module, 1])))
  })

  it('takes every step of a store that recorded them all', () => {
    expect(recordedSteps(everyStep)).toEqual(latestSteps(allModules))
  })

  it('stops a module at the first step the store lacks', () => {
    expect(recordedSteps([...stepsTo(1), { module: 'auth', step: 3, target: 'auth' }]).auth).toBe(1)
  })
})

describe('baselineStore', () => {
  it('records each module that is on at its step, organizations as ever on, nothing kept and nothing external', () => {
    expect(baselineStore(names, liveStore(stepsTo(1)))).toEqual({ lastSteps: recordedSteps(stepsTo(1)), kept: [], organizationsEverOn: true, external: [] })
  })

  it('records a module that is off but has tables as kept, such as personal access tokens', () => {
    const off = settingsStoreNames({})
    const without = { ...off, names: resolveNames({ schema: 'auth', modules: allModules.filter((module) => module !== 'personal_access_tokens') }) }
    const store = baselineStore(without, liveStore())
    expect(store.kept).toMatchObject([{ module: 'personal_access_tokens', step: 1, tables: { personal_access_token: { name: 'personal_access_token', columns: { token_hash: 'token_hash' } } } }])
    expect(store.lastSteps.personal_access_tokens).toBeUndefined()
  })

  it('reads organizations as never on when no table whose rows belong to one has the column that names it', () => {
    const live = liveStore()
    for (const table of ['member', 'invitation', 'personal_access_token']) live.relations[table] = { kind: 'r', columns: [] }
    expect(baselineStore(names, live).organizationsEverOn).toBe(false)
  })

  it('refuses a user table the database has as a view without users.keyTable', () => {
    expect(() => baselineStore(names, liveStore(everyStep, 'v'))).toThrow("The auth store's user is a view or another relation that is not a table: name the table that holds the user ids in users.keyTable")
  })

  it('reads no inherited key as a relation, so a user table named constructor that is missing is refused', () => {
    const named = settingsStoreNames({ tables: { user: { name: 'constructor' } } })
    const live = liveStore()
    delete live.relations.user
    expect(() => baselineStore(named, live)).toThrow("The auth store's schema lacks constructor")
  })

  it('records the user view of users.keyTable as external', () => {
    const keyed = settingsStoreNames({ users: { keyTable: { schema: 'public', table: 'people' } } })
    expect(baselineStore(keyed, liveStore(everyStep, 'v')).external).toEqual(['auth.user'])
  })

  it('refuses a table a recorded step made that the schema lacks under the config name', () => {
    const renamed = settingsStoreNames({ tables: { passkey: { name: 'passkeys' } } })
    expect(() => baselineStore(renamed, liveStore())).toThrow("The auth store's schema lacks passkeys, which the steps the store recorded made")
  })
})
