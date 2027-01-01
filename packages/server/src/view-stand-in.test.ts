import { describe, expect, it } from 'vitest'
import { f, resource, view, type AppAddress } from '@protobase/schema'
import { checkViewQueries } from './check-view-queries'
import { checkViews } from './check-views'
import type { Registry } from './registry'
import { standInErrors } from './view-stand-in'

const calls = resource('calls').table('calls').fields({ id: f.integer().filterable(), caller: f.text(), answered_by: f.text().filterable() }).primaryKey((r) => r.id)
const queues = resource('queues').table('queues').fields({ id: f.integer().filterable(), name: f.text() }).primaryKey((r) => r.id)
// One row per person per call
const participants = resource('call_participants')
  .table('call_participants')
  .fields({
    id: f.integer(),
    call_id: f.relation('calls').filterable(),
    queue_id: f.relation('queues').optional(),
    user_id: f.text().filterable(),
    note: f.text(),
    caller: f.text().lookup({ via: 'call_id', field: 'caller' }),
    queue_name: f.text().lookup({ via: 'queue_id', field: 'name' }),
  })
  .primaryKey((r) => r.id)
const model = participants.toModel()

const openCall: AppAddress = { kind: 'record', resource: 'calls', key: '{{call_id}}' }
const own = view<typeof participants>('call_participants').title((r) => r.note)

describe('standInErrors', () => {
  it('refuses records the sidebar lists that open the record of another resource, naming it and what to do instead', () => {
    expect(standInErrors(own.nav({ recent: { limit: 5 } }).recordOpens(openCall).toModel(), model)).toEqual([
      'recordOpens: its records open "calls" records and stand in for them, as the sidebar lists them under nav.recent, so the filters, actions and links of "calls" do not apply to them. List "calls" itself with a filter instead: https://docs.protobase.net/reference/ui-config/#a-subset-of-a-resource-is-a-filtered-view',
    ])
  })

  it('refuses records the sidebar lists under a named list only', () => {
    const named = own.nav({ hidden: true }).recordOpens(openCall).namedList('noted', (v) => v.names({ singular: 'Note', plural: 'Notes' }).nav({ recent: { limit: 5 } }))
    expect(standInErrors(named.toModel(), model)).toEqual([expect.stringContaining('as the sidebar lists them under nav.recent')])
  })

  it('refuses records titled by the record they open, by its relation or a lookup through it', () => {
    const titled = (title: string) => standInErrors({ ...own.recordOpens(openCall).toModel(), title }, model)
    expect(titled('call_id')).toEqual([expect.stringContaining('as their title "call_id" is that record\'s')])
    expect(titled('caller')).toEqual([expect.stringContaining('as their title "caller" is that record\'s')])
    expect(titled('queue_name')).toEqual([])
  })

  it('judges no stored title that titleFrom replaces, but still the key and the sidebar', () => {
    const derived = own.title((r) => r.call_id).titleFrom((r) => r.note).recordOpens(openCall)
    expect(standInErrors(derived.toModel(), model)).toEqual([])
    expect(standInErrors(derived.nav({ recent: { limit: 5 } }).toModel(), model)).toEqual([expect.stringContaining('as the sidebar lists them under nav.recent')])
  })

  it('refuses records with the key of the record they open, also when the sidebar hides them', () => {
    const myCalls = resource('my_calls').table('calls').fields({ id: f.integer(), caller: f.text() }).primaryKey((r) => r.id)
    const opens = view<typeof myCalls>('my_calls').title((r) => r.caller).nav({ hidden: true }).recordOpens({ kind: 'record', resource: 'calls', key: '{{id}}' })
    expect(standInErrors(opens.toModel(), myCalls.toModel())).toEqual([expect.stringContaining('as they have the same key')])
  })

  it('refuses them under a condition or with several addresses of one resource too', () => {
    const listed = own.nav({ recent: { limit: 5 } })
    expect(standInErrors(listed.recordOpens(openCall, { when: 'call_id:*' }).toModel(), model)).toHaveLength(1)
    expect(standInErrors(listed.recordOpens([{ ...openCall, tab: 'Notes' }, openCall]).toModel(), model)).toHaveLength(1)
  })

  it('takes records of their own that are read on the page of another, such as a message in its channel', () => {
    expect(standInErrors(own.recordOpens(openCall).toModel(), model)).toEqual([])
    expect(standInErrors(own.nav({ hidden: true, recent: { limit: 5 } }).recordOpens(openCall).toModel(), model)).toEqual([])
  })

  it('takes records that open their own resource, a page, or one of several resources', () => {
    const listed = own.nav({ recent: { limit: 5 } })
    const taken = (to: AppAddress | AppAddress[]) => standInErrors(listed.recordOpens(to).toModel(), model)
    expect(taken({ kind: 'record', resource: 'call_participants', key: '{{id}}' })).toEqual([])
    expect(taken({ kind: 'page', page: 'calls' })).toEqual([])
    expect(taken([openCall, { kind: 'record', resource: 'queues', key: '{{queue_id}}' }])).toEqual([])
    expect(taken({ kind: 'record', resource: '{{note}}', key: '{{call_id}}' })).toEqual([])
    expect(standInErrors(listed.toModel(), model)).toEqual([])
  })

  it('stops the build, doctor and startup once per view', () => {
    const standIn = own.nav({ recent: { limit: 5 } }).recordOpens(openCall).namedList('noted', (v) => v.names({ singular: 'Note', plural: 'Notes' })).toModel()
    const models = [calls, queues, participants].map((one) => one.toModel())
    const registry = { entries: models.map((one) => ({ name: one.name, model: one })) } as unknown as Registry
    const once = /^[^\n]*\n {2}- View "call_participants": recordOpens: its records open "calls" records[^\n]*$/
    expect(() => checkViewQueries(models, [standIn])).toThrow(once)
    expect(() => checkViews(registry, [standIn])).toThrow(once)
  })

  it('takes the subset as a filtered list of the resource itself, also through related records', () => {
    const filter = 'related(id, call_participants.call_id, (user_id = @user.id))'
    const mine = view<typeof calls>('calls')
      .title((r) => r.caller)
      .nav({ recent: { filter: 'answered_by = @user.id' } })
      .namedList('mine', (v) => v.names({ singular: 'Call', plural: 'My calls' }).nav({ recent: { filter } }).list((r) => ({ columns: [r.caller], filter })))
      .toModel(calls.toModel())
    expect(() => checkViewQueries([calls.toModel(), model], [mine])).not.toThrow()
  })
})
