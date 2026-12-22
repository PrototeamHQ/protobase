import { describe, expect, it } from 'vitest'
import type { ResourceModel } from '@protobase/schema'
import { followedDestination } from './frame-destination'

const models = { tasks: { name: 'tasks', primaryKey: ['id'], fields: { id: { name: 'id', type: 'integer' } } } as unknown as ResourceModel }
const known = { models, pages: new Set(['today']) }

describe('followedDestination', () => {
  it('follows an address of the app the models have, and web and mail links', () => {
    expect(followedDestination({ to: { kind: 'record', resource: 'tasks', key: '7' } }, known)).toEqual({ kind: 'address', to: { kind: 'record', resource: 'tasks', key: '7' } })
    expect(followedDestination({ to: { kind: 'page', page: 'today' } }, known)).toMatchObject({ kind: 'address' })
    expect(followedDestination({ href: 'https://example.com/a' }, known)).toEqual({ kind: 'href', href: 'https://example.com/a' })
    expect(followedDestination({ href: 'mailto:a@example.com' }, known)).toMatchObject({ kind: 'href' })
  })

  it('refuses an address the app does not have, one with paths, and links that would run in the app', () => {
    expect(followedDestination({ to: { kind: 'record', resource: 'secrets', key: '1' } }, known)).toBeUndefined()
    expect(followedDestination({ to: { kind: 'record', resource: 'tasks', key: '{{id}}' } }, known)).toBeUndefined()
    expect(followedDestination({ href: 'javascript:alert(1)' }, known)).toBeUndefined()
    expect(followedDestination({ href: '/tasks/7' }, known)).toBeUndefined()
  })

  it('takes what is no text in an address as its text, and refuses one without a resource, rather than fail', () => {
    expect(followedDestination({ to: { kind: 'page', page: 'today', params: { year: 2026, open: true, tab: null, team: 'ops' } } }, known)).toEqual({ kind: 'address', to: { kind: 'page', page: 'today', params: { year: '2026', open: 'true', team: 'ops' } } })
    expect(followedDestination({ to: { kind: 'record', resource: 'tasks', key: 7, tab: 3 } }, known)).toEqual({ kind: 'address', to: { kind: 'record', resource: 'tasks', key: 7, tab: '3' } })
    expect(followedDestination({ to: { kind: 'create', resource: 'tasks', values: { id: 4 } } }, known)).toEqual({ kind: 'address', to: { kind: 'create', resource: 'tasks', values: { id: '4' } } })
    for (const to of [{ kind: 'list' }, { kind: 'record', key: '1' }, { kind: 'nowhere' }, { kind: 'list', resource: 5 }, { kind: 'list', resource: 'tasks', filter: { a: 1 } }]) expect(followedDestination({ to }, known)).toBeUndefined()
  })
})
