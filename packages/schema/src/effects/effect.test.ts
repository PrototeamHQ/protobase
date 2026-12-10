import { describe, expect, it } from 'vitest'
import type { AnyField } from '../field'
import { f } from '../fields'
import { resource } from '../resource'
import { effect } from './effect'
import type { Effect, EffectChange, EffectContext } from './effect-types'

const domains = resource('domains')
  .table('domains')
  .fields({ id: f.integer().readOnly(), name: f.text(), target: f.text(), secret: f.text().sensitive(), records: f.json().optional().readOnly(), note: f.text().optional() })
  .primaryKey((r) => r.id)

const context = { db: undefined as never, signal: new AbortController().signal } satisfies EffectContext

type Domain = { id: number; name: string; target: string }

const change = (key: string, before: Domain | null, after: Domain | null, value: unknown = null): EffectChange<Domain> => ({ key, before, after, value })

describe('effect()', () => {
  it('keeps its name, fields, condition and attempts beside its run', async () => {
    const run = async (changes: EffectChange<Domain>[]) => changes.map(() => ({ ok: true as const }))
    const built = effect<typeof domains>({ name: 'domain_dns', on: ['target'], when: 'name != ""', maxAttempts: 3, run })
    expect(built).toEqual({ kind: 'effect', name: 'domain_dns', on: ['target'], when: 'name != ""', maxAttempts: 3, run })
  })

  it('refuses a name with other characters, no fields and attempts below one', () => {
    const run = async () => []
    expect(() => effect({ name: 'app-dns', on: ['target'], run })).toThrow('Effect "app-dns": its name may only hold letters, digits and "_"')
    expect(() => effect({ name: 'dns', on: [], run })).toThrow('Effect "dns": `on` names no field')
    expect(() => effect({ name: 'dns', on: ['target'], maxAttempts: 0, run })).toThrow('maxAttempts must be a whole number of at least 1')
  })
})

describe('effect.each()', () => {
  const calls: string[] = []
  const each = effect.each<typeof domains>({
    name: 'domain_dns',
    on: ['target'],
    create: ({ key, after }) => (calls.push(`create ${key} ${after.target}`), `record-${key}`),
    update: ({ key, value, after }) => void calls.push(`update ${key} ${String(value)} ${after.target}`),
    delete: ({ key, value }) => {
      calls.push(`delete ${key} ${String(value)}`)
      if (key === '3') throw new Error('refused')
    },
  })

  it('calls one handler per change, in order, and writes back what create gives and null after delete', async () => {
    calls.length = 0
    const a = { id: 1, name: 'a.test', target: 'x' }
    const results = await each.run([change('1', null, a), change('2', a, { ...a, target: 'y' }, 'record-2'), change('4', a, null, 'record-4')], context)
    expect(calls).toEqual(['create 1 x', 'update 2 record-2 y', 'delete 4 record-4'])
    expect(results).toEqual([{ ok: true, value: 'record-1' }, { ok: true }, { ok: true, value: null }])
  })

  it("fails only the change whose handler threw, with its message", async () => {
    const a = { id: 3, name: 'c.test', target: 'x' }
    const results = await each.run([change('3', a, null, 'record-3'), change('5', null, a)], context)
    expect(results).toEqual([{ ok: false, error: 'refused' }, { ok: true, value: 'record-5' }])
  })

  it('deletes then creates an update when it has no update handler', async () => {
    calls.length = 0
    const replace: Effect = effect.each<typeof domains>({
      name: 'domain_dns',
      on: ['target'],
      create: ({ after }) => (calls.push(`create ${after.target}`), `new-${after.target}`),
      delete: ({ value }) => void calls.push(`delete ${String(value)}`),
    })
    const a = { id: 1, name: 'a.test', target: 'x' }
    expect(await replace.run([change('1', a, { ...a, target: 'y' }, 'old')], context)).toEqual([{ ok: true, value: 'new-y' }])
    expect(calls).toEqual(['delete old', 'create y'])
  })

  it('clears the handle of an update it deleted then created when create gives none', async () => {
    const replace: Effect = effect.each<typeof domains>({ name: 'domain_dns', on: ['target'], create: () => undefined, delete: () => undefined })
    const a = { id: 1, name: 'a.test', target: 'x' }
    expect(await replace.run([change('1', a, { ...a, target: 'y' }, 'old')], context)).toEqual([{ ok: true, value: null }])
  })

  it('refuses an effect without a handler', () => {
    expect(() => effect.each({ name: 'dns', on: ['target'] })).toThrow('Effect "dns": give it create, update, delete or several')
  })
})

describe('.effect() and .effects()', () => {
  const dns = effect.each<typeof domains>({ name: 'domain_dns', on: ['target'], when: 'name != ""', create: () => undefined })
  const audit = effect.each<typeof domains>({ name: 'audit_log', on: ['name'], delete: () => undefined })
  // The domains with their records and note fields as given.
  const domainsWith = (records: AnyField, note: AnyField = f.text().optional()) =>
    resource('domains').table('domains').fields({ id: f.integer().readOnly(), name: f.text(), target: f.text(), records, note }).primaryKey((r) => r.id)

  it("keeps a field's effect with its field, then the resource's own, and the code by name", () => {
    const built = domainsWith(f.json().optional().readOnly().effect(dns)).effects([audit])
    expect(built.toModel().effects).toEqual([
      { name: 'domain_dns', field: 'records', on: ['target'], when: 'name != ""' },
      { name: 'audit_log', on: ['name'] },
    ])
    expect(built.effectDefinitions()).toEqual({ domain_dns: dns, audit_log: audit })
  })

  it('refuses fields it cannot run on or write back into, a bad condition and a name twice', () => {
    const on = (fields: string[], options: { when?: string } = {}) => effect.each({ name: 'e', on: fields, ...options, delete: () => undefined })
    expect(() => domains.effects([on(['nope'])]).toModel()).toThrow('effect "e" runs on "nope", which is not a field')
    expect(() => domains.effects([on(['secret'])]).toModel()).toThrow('effect "e" runs on "secret", which is sensitive')
    expect(() => domains.history({ ignore: ['note'] }).effects([on(['note'])]).toModel()).toThrow('effect "e" runs on "note", whose changes history ignores')
    expect(() => domainsWith(f.json().optional().readOnly().effect(on(['records']))).toModel()).toThrow('effect "e" runs on "records", the field it writes back into')
    expect(() => domainsWith(f.json().optional(), f.text().optional().effect(on(['target']))).toModel()).toThrow('effect "e" is on "note", which must be readOnly()')
    expect(() => domainsWith(f.json().optional().readOnly().effect(on(['target']))).history({ ignore: ['records'] }).toModel()).toThrow('effect "e" is on "records", whose changes history ignores')
    expect(() => domainsWith(f.integer().formula('id * 2').effect(on(['target']))).toModel()).toThrow('effect "e" is on "records", a formula')
    expect(() => domains.effects([on(['target'], { when: 'nope = 1' })]).toModel()).toThrow('effect "e" has a when that')
    expect(() => domains.history({ ignore: ['note'] }).effects([on(['target'], { when: 'isNull(note)' })]).toModel()).toThrow('effect "e" has a when on "note", whose changes history ignores')
    expect(() => domainsWith(f.json().optional().readOnly().effect(on(['target'], { when: 'isNull(records)' }))).toModel()).toThrow('effect "e" has a when on "records", the field it writes back into')
    expect(() => domains.effects([on(['target']), on(['name'])]).toModel()).toThrow('effect "e" is declared twice')
  })
})
