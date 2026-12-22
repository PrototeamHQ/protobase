import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { checkViews } from './check-views'
import type { Registry } from './registry'

const hosts = resource('hosts').table('hosts').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id)
const networks = resource('networks')
  .table('networks')
  .fields({ id: f.integer(), host_id: f.relation('hosts').filterable(), for_vms: f.boolean().filterable(), is_default: f.boolean().sortable(), note: f.text(), secret: f.text().sensitive() })
  .primaryKey((r) => r.id)
const vms = resource('vms').table('vms').fields({ id: f.integer(), host_id: f.relation('hosts'), network_id: f.relation('networks'), extra_network_id: f.relation('networks').optional(), name: f.text() }).primaryKey((r) => r.id)

const registry = { entries: [hosts, networks, vms].map((built) => ({ name: built.toModel().name, model: built.toModel() })) } as unknown as Registry

const chosen = (choices: Parameters<ReturnType<typeof view<typeof vms>>['fields']>[0]) => view<typeof vms>('vms').fields(choices).toModel()

describe('relation choices', () => {
  it('takes a filter over the target that reads the form, and an order the target sorts by', () => {
    const vmsView = chosen((r) => ({ network_id: r.network_id.choices({ filter: 'host_id = {{@form.host_id}} AND for_vms = true', orderBy: 'is_default desc' }) }))
    expect(() => checkViews(registry, [vmsView])).not.toThrow()
  })

  it('offers leaving a field empty only where it may be', () => {
    expect(() => checkViews(registry, [chosen((r) => ({ extra_network_id: r.extra_network_id.choices({ none: { label: 'No network', detail: 'The VM has no NIC.' } }) }))])).not.toThrow()
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ none: { label: 'No network' } }) }))])).toThrow('choices of "network_id": none leaves "network_id" empty, and it cannot be: make it .optional()')
  })

  it('refuses choices on a field that is no relation', () => {
    expect(() => checkViews(registry, [chosen((r) => ({ name: r.name.choices({ filter: 'id = 1' }) }))])).toThrow('choices of "name" need a relation field, not text')
  })

  it('refuses a filter or order the target cannot serve', () => {
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ filter: 'note = "x"' }) }))])).toThrow('choices of "network_id": filter:')
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ orderBy: 'note' }) }))])).toThrow('choices of "network_id": orderBy:')
  })

  it('refuses a slot that reads anything but a field of the form', () => {
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ filter: 'host_id = {{host_id}}' }) }))])).toThrow(
      'choices of "network_id": "{{host_id}}" is no form value; choices read the form as {{@form.<field>}}',
    )
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ filter: 'host_id = {{@form.rack_id}}' }) }))])).toThrow('choices of "network_id": "{{@form.rack_id}}" names no field of vms')
  })

  it('takes a detail line of fields the target has, and none it keeps sensitive', () => {
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ detail: ['is_default', 'note'] }) }))])).not.toThrow()
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ detail: ['bridge'] }) }))])).toThrow('choices of "network_id": detail names field "bridge", which networks does not have')
    expect(() => checkViews(registry, [chosen((r) => ({ network_id: r.network_id.choices({ detail: ['secret'] }) }))])).toThrow('choices of "network_id": detail names sensitive field "secret", which a list never carries')
  })
})
