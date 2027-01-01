import { describe, expect, it } from 'vitest'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { ShoppingCart, Table2, Tags } from 'lucide-react'
import { navFromMeta } from './nav-from-meta'

const model = (name: string, schema: string) => ({ name, table: { schema, name }, fields: {}, primaryKey: ['id'] }) as ResourceModel

describe('navFromMeta', () => {
  it('lists only resources with a view and honours nav.hidden', () => {
    const view = (resource: string, extra = {}) => ({ resource, fields: {}, filters: [], layout: [], actions: [], ...extra }) as unknown as ViewModel
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { orders: model('orders', 'sales'), orderLines: model('orderLines', 'sales'), audit: model('audit', 'core') },
      views: { orders: view('orders'), orderLines: view('orderLines', { nav: { hidden: true } }) },
    }
    expect(navFromMeta(meta).flatMap((group) => group.items.map((item) => item.id))).toEqual(['orders'])
  })

  it('gives each named list an entry of its own, placed by its own nav', () => {
    const named = (name: string, extra = {}) => ({ name, names: { singular: name, plural: `The ${name}` }, filters: [], ...extra })
    const view = (extra = {}) =>
      ({ resource: 'changelog', fields: {}, filters: [], layout: [], actions: [], lists: [named('updates', { nav: { group: 'History', order: 1 } }), named('hidden', { nav: { hidden: true } })], ...extra }) as unknown as ViewModel
    const meta = (extra = {}) => ({ etag: '"x"', appName: 'Protobase', permissions: {}, pages: {}, resources: { changelog: model('changelog', 'core') }, views: { changelog: view(extra) } })
    const items = (groups: ReturnType<typeof navFromMeta>) => groups.flatMap((group) => group.items.map((item) => [group.label, item.id, item.label, item.href]))
    expect(items(navFromMeta(meta(), '/admin'))).toEqual([
      ['Admin', 'changelog', 'Changelog', '/admin/changelog'],
      ['History', 'changelog/updates', 'The updates', '/admin/changelog?list=updates'],
    ])
    expect(items(navFromMeta(meta({ nav: { hidden: true } }), '/admin'))).toEqual([['History', 'changelog/updates', 'The updates', '/admin/changelog?list=updates']])
  })

  it("lists the resources of a source that cannot be read under its label, each with the problem, and none while it loads", () => {
    const view = (resource: string) => ({ resource, fields: {}, filters: [], layout: [], actions: [] }) as unknown as ViewModel
    const desk = { url: 'https://desk.example.com/api/v1', label: 'Service desk', resources: ['tickets', 'ticket_notes'] }
    const cloud = { url: 'https://cloud.example.com/api/v1', label: 'Cloud', resources: ['tasks'] }
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { orders: model('orders', 'sales') },
      views: { orders: view('orders') },
      sources: [{ source: desk, state: 'error' as const, error: new Error('down') }, { source: cloud, state: 'loading' as const }],
    }
    const groups = navFromMeta(meta, '/admin')
    expect(groups.map((group) => group.label)).toEqual(['Sales', 'Service desk'])
    expect(groups[1]!.items.map((item) => [item.label, item.href, item.problem])).toEqual([
      ['Tickets', '/admin/tickets', 'Cannot reach Service desk'],
      ['Ticket notes', '/admin/ticket_notes', 'Cannot reach Service desk'],
    ])
  })

  it("lists the resources a visitor is asked to sign in for where their views place them, and under Account without a place", () => {
    const view = (resource: string) => ({ resource, fields: {}, filters: [], layout: [], actions: [] }) as unknown as ViewModel
    const prompt = { title: 'Sign in', description: 'To keep them.' }
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { listings: model('listings', 'market') },
      views: { listings: { ...view('listings'), nav: { group: 'Browse' } } },
      signIn: {
        favorites: { resource: 'favorites', names: { singular: 'Favorite', plural: 'Favorites' }, nav: { group: 'Browse', order: 0 }, signIn: prompt },
        alerts: { resource: 'alerts', signIn: prompt },
        notes: { resource: 'notes', nav: { hidden: true }, signIn: prompt },
      },
    }
    expect(navFromMeta(meta, '/app').map((group) => [group.label, group.items.map((item) => [item.label, item.href])])).toEqual([
      ['Browse', [['Favorites', '/app/favorites'], ['Listings', '/app/listings']]],
      ['Account', [['Alerts', '/app/alerts']]],
    ])
  })

  it('honours nav group and order', () => {
    const view = (resource: string, nav: object) => ({ resource, fields: {}, filters: [], layout: [], actions: [], nav }) as unknown as ViewModel
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { orders: model('orders', 'sales'), invoices: model('invoices', 'sales') },
      views: { orders: view('orders', { order: 2, group: 'Revenue' }), invoices: view('invoices', { order: 1, group: 'Revenue' }) },
    }
    const groups = navFromMeta(meta)
    expect(groups.map((group) => group.label)).toEqual(['Revenue'])
    expect(groups[0]!.items.map((item) => item.id)).toEqual(['invoices', 'orders'])
  })

  it("takes an entry's icon from its view, and its named lists' too, and the table icon whatever the resource is called without one", () => {
    const view = (resource: string, extra = {}) => ({ resource, fields: {}, filters: [], layout: [], actions: [], ...extra }) as unknown as ViewModel
    const updates = { name: 'open', names: { singular: 'Open order', plural: 'Open orders' }, filters: [] }
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { orders: model('orders', 'public'), tags: model('tags', 'public'), notes: model('notes', 'public') },
      views: { orders: view('orders'), tags: view('tags', { icon: 'tags', lists: [updates] }), notes: view('notes', { icon: 'no-such-icon' }) },
    }
    expect(navFromMeta(meta).flatMap((group) => group.items.map((item) => [item.id, item.icon]))).toEqual([
      ['orders', Table2],
      ['tags', Tags],
      ['tags/open', Tags],
      ['notes', Table2],
    ])
  })

  it("gives a visitor's sign-in entry its view's icon", () => {
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: {},
      views: {},
      signIn: { orders: { resource: 'orders', icon: 'shopping-cart', signIn: { title: 'Sign in', description: 'To order.' } } },
    }
    expect(navFromMeta(meta).flatMap((group) => group.items.map((item) => item.icon))).toEqual([ShoppingCart])
  })

  it('groups resources by schema and prefers view names', () => {
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { orders: model('orders', 'sales'), invoices: model('invoices', 'sales'), companies: model('companies', 'crm') },
      views: {
        orders: { resource: 'orders', names: { singular: 'Order', plural: 'Orders' }, fields: {}, filters: [], layout: [], actions: [] } as ViewModel,
        invoices: { resource: 'invoices', fields: {}, filters: [], layout: [], actions: [] } as ViewModel,
        companies: { resource: 'companies', fields: {}, filters: [], layout: [], actions: [] } as ViewModel,
      },
    }
    const groups = navFromMeta(meta, '/admin')
    expect(groups.map((group) => group.label)).toEqual(['Sales', 'CRM'])
    expect(groups[0]!.items.map((item) => [item.label, item.href])).toEqual([
      ['Orders', '/admin/orders'],
      ['Invoices', '/admin/invoices'],
    ])
  })

  it('shows the default public schema without a group name', () => {
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { tenants: model('tenants', 'public'), orders: model('orders', 'sales') },
      views: {
        tenants: { resource: 'tenants', fields: {}, filters: [], layout: [], actions: [] } as ViewModel,
        orders: { resource: 'orders', fields: {}, filters: [], layout: [], actions: [] } as ViewModel,
      },
    }
    expect(navFromMeta(meta).map((group) => group.label)).toEqual(['', 'Sales'])
  })

  it('leaves user menu resources out and attaches recent records', () => {
    const view = (resource: string) => ({ resource, fields: {}, filters: [], layout: [], actions: [] }) as unknown as ViewModel
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      resources: { orders: model('orders', 'sales'), organizations: model('organizations', 'core') },
      views: { orders: view('orders'), organizations: view('organizations') },
      pages: {},
      userMenu: { items: [{ kind: 'resource' as const, resource: 'organizations' }] },
    }
    const groups = navFromMeta(meta, '', { orders: { state: 'loading' } })
    expect(groups.flatMap((group) => group.items.map((item) => [item.id, item.recent]))).toEqual([['orders', { state: 'loading' }]])
  })

  it('attaches recent records to a named list apart from its view\'s own', () => {
    const calls = { resource: 'calls', fields: {}, filters: [], layout: [], actions: [], lists: [{ name: 'mine', names: { singular: 'My call', plural: 'My calls' }, filters: [] }] } as unknown as ViewModel
    const meta = { etag: '"x"', appName: 'Protobase', permissions: {}, resources: { calls: model('calls', 'public') }, views: { calls }, pages: {} }
    const groups = navFromMeta(meta, '', { 'calls/mine': { state: 'loading' } })
    expect(groups.flatMap((group) => group.items.map((item) => [item.id, item.label, item.recent]))).toEqual([['calls', 'Calls', undefined], ['calls/mine', 'My calls', { state: 'loading' }]])
  })

  it('links an entry to its create form for a caller who may create, as nav.create asks', () => {
    const permissions = (create: boolean) => ({ create, update: true, delete: true, conditional: [] })
    const view = (resource: string, nav: object, extra = {}) => ({ resource, names: { singular: 'Message', plural: 'Messages' }, fields: {}, filters: [], layout: [], actions: [], nav, ...extra }) as unknown as ViewModel
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: { direct_messages: permissions(true), notes: permissions(true), posts: permissions(false), drafts: permissions(false) },
      resources: { direct_messages: model('direct_messages', 'chat'), notes: model('notes', 'chat'), posts: model('posts', 'chat'), drafts: model('drafts', 'chat') },
      views: {
        direct_messages: view('direct_messages', { create: true }),
        notes: view('notes', { create: { label: 'Write a note' } }),
        posts: view('posts', { create: true }),
        drafts: view('drafts', { create: true }, { create: { page: 'compose' } }),
      },
      pages: { compose: { name: 'compose', title: 'Compose', nav: { hidden: true }, tree: { type: 'Page', props: { title: 'Compose' }, children: [] } } },
    }
    const links = Object.fromEntries(navFromMeta(meta, '/admin').flatMap((group) => group.items.map((item) => [item.id, item.create])))
    expect(links).toEqual({
      direct_messages: { label: 'New message', href: '/admin/direct_messages/new' },
      notes: { label: 'Write a note', href: '/admin/notes/new' },
      posts: undefined,
      drafts: { label: 'New message', href: '/admin/drafts/new' },
    })
  })

  it('shows an entry for creators only to a caller the list offers New', () => {
    const permissions = (create: boolean) => ({ create, update: true, delete: true, conditional: [] })
    const view = (resource: string, extra = {}) => ({ resource, fields: {}, filters: [], layout: [], actions: [], ...extra }) as unknown as ViewModel
    const meta = (create: boolean) => ({
      etag: '"x"',
      appName: 'Protobase',
      permissions: { forms: permissions(create) },
      pages: {},
      resources: { forms: model('forms', 'public'), answers: model('answers', 'public') },
      views: { forms: view('forms', { nav: { creatorsOnly: true } }), answers: view('answers') },
    })
    const ids = (groups: ReturnType<typeof navFromMeta>) => groups.flatMap((group) => group.items.map((item) => item.id))
    expect(ids(navFromMeta(meta(true)))).toEqual(['forms', 'answers'])
    expect(ids(navFromMeta(meta(false)))).toEqual(['answers'])
  })

  it('puts the tables users add and the list they are made from under one Tables group', () => {
    const view = (resource: string, extra = {}) => ({ resource, fields: {}, filters: [], layout: [], actions: [], ...extra }) as unknown as ViewModel
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      pages: {},
      resources: { user_tables: model('user_tables', 'table_definitions'), notes: model('notes', 'user_tables') },
      views: { user_tables: view('user_tables', { names: { singular: 'Table', plural: 'Tables' }, nav: { order: 0 } }), notes: view('notes') },
    }
    expect(navFromMeta(meta).flatMap((group) => group.items.map((item) => [group.label, item.label, item.href]))).toEqual([
      ['Tables', 'Tables', '/user_tables'],
      ['Tables', 'Notes', '/notes'],
    ])
  })

  it('puts pages first, in their group or under Pages, and honours their nav', () => {
    const view = (resource: string, nav: object = {}) => ({ resource, fields: {}, filters: [], layout: [], actions: [], nav }) as unknown as ViewModel
    const page = (name: string, nav?: object) => ({ name, title: name.toUpperCase(), tree: { type: 'Page', props: { title: name }, children: [] }, ...(nav && { nav }) })
    const meta = {
      etag: '"x"',
      appName: 'Protobase',
      permissions: {},
      resources: { companies: model('companies', 'crm'), orders: model('orders', 'sales') },
      views: { companies: view('companies'), orders: view('orders') },
      pages: { overview: page('overview', { group: 'Sales', order: 0 }), help: page('help'), hidden: page('hidden', { hidden: true }) },
    }
    const groups = navFromMeta(meta, '/admin')
    expect(groups.map((group) => [group.label, group.items.map((item) => item.id)])).toEqual([['Sales', ['overview', 'orders']], ['Pages', ['help']], ['CRM', ['companies']]])
    expect(groups[0]!.items[0]).toMatchObject({ label: 'OVERVIEW', href: '/admin/overview' })
  })

  it('leaves pages in the user menu out of the sidebar', () => {
    const page = (name: string) => ({ name, title: name, tree: { type: 'Page', props: { title: name }, children: [] } })
    const meta = { etag: '"x"', appName: 'Protobase', permissions: {}, resources: {}, views: {}, pages: { overview: page('overview'), billing: page('billing') }, userMenu: { items: [{ kind: 'page' as const, page: 'billing' }] } }
    expect(navFromMeta(meta).flatMap((group) => group.items.map((item) => item.id))).toEqual(['overview'])
  })
})
