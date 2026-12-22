import { Kysely, DummyDriver, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'
import { Text, frame, tree } from '@protobase/layout'
import { f, fieldRef, resource, view } from '@protobase/schema'
import { as, testAuthenticator } from '../../../test-support/server'
import { createAdmin } from './create-admin'

// Orders whose margin only admins read, with a frame that edits a note and one that draws the list as a map, each with
// a fallback of what to show where the frame does not draw
const isAdmin = (ctx: { user?: { roles?: readonly string[] } }) => ctx.user?.roles?.includes('admin') ?? false
const orders = resource('orders')
  .table('orders')
  .fields({ id: f.integer().readOnly().filterable().sortable(), number: f.text(), note: f.text(), margin: f.integer().access({ read: isAdmin }) })
  .primaryKey((r) => r.id)
const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (d) => new PostgresIntrospector(d), createQueryCompiler: () => new PostgresQueryCompiler() } })
const frames = { NoteEditor: { src: '/frames/NoteEditor.html' }, OrderMap: { src: '/frames/OrderMap.html' } } as never

const Margin = tree('Margin', { needs: 'record', fields: ['margin'] }, Text({ children: 'Margin {{margin}}' }))
const NoteEditor = frame('NoteEditor', { bundle: './note.tsx', needs: 'form', fallback: [Text({ children: 'Order {{number}}' }), Text({ children: 'Its margin, {{margin}}' }), Margin({})] })
const withNoteFrame = view<typeof orders>('orders').fields((r) => ({ note: r.note.frame(NoteEditor({})) }))

const served = async (role: string) => {
  const app = createAdmin({ resources: [orders], views: [withNoteFrame], db, authenticate: testAuthenticator, frames })
  const body = await (await app.request('/api/meta', { headers: as(1, role) })).json()
  return body.views.find((entry: { resource: string }) => entry.resource === 'orders').fields.note.frame
}

describe("a frame's fallback", () => {
  it('is served expanded and pruned for each caller, a field they may not read named nowhere in it', async () => {
    const viewer = await served('viewer')
    expect(JSON.stringify(viewer.fallback)).not.toContain('{{margin}}')
    expect(JSON.stringify(viewer.fallback)).not.toContain('"Component"')
    expect(JSON.stringify(viewer.fallback)).toContain('Order {{number}}')
    expect(JSON.stringify((await served('admin')).fallback)).toContain('Margin {{margin}}')
  })

  it('stops startup on a field its resource does not have, in a list display named or not', () => {
    const OrderMap = frame('OrderMap', { bundle: './map.tsx', needs: 'list', fallback: [Text({ children: '{{nope}}' })] })
    const named = view<typeof orders>('orders').namedList('mapped', (v) => v.names({ singular: 'Mapped order', plural: 'Mapped orders' }).list((r, d) => ({ columns: [r.number], displays: [d.frame(OrderMap({}), { name: 'map', label: 'Map', fields: [r.number] })] })))
    expect(() => createAdmin({ resources: [orders], views: [named], db, authenticate: testAuthenticator, frames })).toThrow(/list "mapped" display "map": fallback: .*"nope"/)
  })

  it('stops startup of a bundle without the page of a frame its config uses, which would show the fallback forever', () => {
    expect(() => createAdmin({ resources: [orders], views: [withNoteFrame], db, authenticate: testAuthenticator, frames: {} as never })).toThrow('<NoteEditor> has no page in the bundle: build it again with protobase build')
    expect(() => createAdmin({ resources: [orders], views: [withNoteFrame], db, authenticate: testAuthenticator })).not.toThrow()
  })
})

describe("a slot frame's own props", () => {
  const NoteBy = frame<{ value: unknown }>('NoteBy', { bundle: './note.tsx', needs: 'form' })
  const viewWith = (field: string) => view<typeof orders>('orders').fields((r) => ({ note: r.note.frame(NoteBy({ value: fieldRef(field) })) }))
  const meta = async (role: string, field: string) => {
    const app = createAdmin({ resources: [orders], views: [viewWith(field)], db, authenticate: testAuthenticator, frames: { NoteBy: { src: '/frames/NoteBy.html' } } as never })
    return (await (await app.request('/api/meta', { headers: as(1, role) })).json()).views.find((entry: { resource: string }) => entry.resource === 'orders').fields.note
  }

  it("go with the frame for a caller who may not read a field they reference, who gets the field's own editor", async () => {
    expect((await meta('admin', 'margin')).frame).toBeDefined()
    expect((await meta('viewer', 'margin')).frame).toBeUndefined()
    expect(JSON.stringify(await meta('viewer', 'margin'))).not.toContain('margin')
  })

  it('stop startup on a field the resource does not have', () => {
    expect(() => createAdmin({ resources: [orders], views: [viewWith('nope')], db, authenticate: testAuthenticator, frames: { NoteBy: { src: '/frames/NoteBy.html' } } as never })).toThrow('nope')
  })
  it('go too where the field is one through a relation, and stay for a relation field they may read', async () => {
    const customers = resource('customers')
      .table('customers')
      .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), tier: f.text().access({ read: isAdmin }) })
      .primaryKey((r) => r.id)
    const linked = resource('orders')
      .table('orders')
      .fields({ id: f.integer().readOnly().filterable().sortable(), note: f.text(), customer_id: f.relation('customers').filterable() })
      .primaryKey((r) => r.id)
    const frameOf = async (role: string, field: string) => {
      const written = view<typeof linked>('orders').fields((r) => ({ note: r.note.frame(NoteBy({ value: fieldRef(field) })) }))
      const app = createAdmin({ resources: [linked, customers], views: [written], db, authenticate: testAuthenticator, frames: { NoteBy: { src: '/frames/NoteBy.html' } } as never })
      return (await (await app.request('/api/meta', { headers: as(1, role) })).json()).views.find((entry: { resource: string }) => entry.resource === 'orders').fields.note?.frame
    }
    expect(await frameOf('viewer', 'customer_id.tier')).toBeUndefined()
    expect(await frameOf('viewer', 'customer_id.name')).toBeDefined()
    expect(await frameOf('admin', 'customer_id.tier')).toBeDefined()
  })

  it('leave a list that opened in the frame to open as one without a default', async () => {
    const OrderMap = frame<{ by: unknown }>('OrderMap', { bundle: './map.tsx', needs: 'list' })
    const mapped = view<typeof orders>('orders').list((r, d) => ({ columns: [r.number], default: 'map', displays: [d.frame(OrderMap({ by: fieldRef('margin') }), { name: 'map', label: 'Map', fields: [r.number] })] }))
    const listOf = async (role: string) => {
      const app = createAdmin({ resources: [orders], views: [mapped], db, authenticate: testAuthenticator, frames })
      return (await (await app.request('/api/meta', { headers: as(1, role) })).json()).views.find((entry: { resource: string }) => entry.resource === 'orders').list
    }
    expect(await listOf('viewer')).toEqual({ columns: ['number'] })
    expect((await listOf('admin')).default).toBe('map')
  })
})
