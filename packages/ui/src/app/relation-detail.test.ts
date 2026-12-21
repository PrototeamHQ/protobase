import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { relationDetail } from './relation-detail'

const networks = resource('networks')
  .table('networks')
  .fields({ id: f.integer(), name: f.text(), kind: f.enum(['bridge', 'network']), bridge: f.text().optional(), vm_default: f.boolean(), size: f.integer().optional() })
  .primaryKey((r) => r.id)
const networksView = view<typeof networks>('networks')
  .fields((r) => ({ kind: r.kind.valueLabels({ bridge: 'Host bridge', network: 'Virtual network' }), vm_default: r.vm_default.label('Default for new VMs'), size: r.size.format('bytes') }))
  .toModel()

describe('relationDetail', () => {
  it('writes the fields that hold a value as the view names them, a true flag by its label', () => {
    const row = { id: 1, name: 'lan', kind: 'bridge', bridge: 'br0', vm_default: true, size: 2048 }
    expect(relationDetail(networks.toModel(), networksView, ['vm_default', 'kind', 'bridge', 'size'], row)).toBe('Default for new VMs · Host bridge · br0 · 2.0 KiB')
  })

  it('leaves out an empty value and a false flag', () => {
    expect(relationDetail(networks.toModel(), networksView, ['vm_default', 'kind', 'bridge'], { id: 2, name: 'nat', kind: 'network', bridge: null, vm_default: false })).toBe('Virtual network')
    expect(relationDetail(networks.toModel(), networksView, ['bridge'], { id: 2, bridge: '' })).toBe('')
  })
})
