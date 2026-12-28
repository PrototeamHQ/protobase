import { f, resource } from '@protobase/schema'
import { describe, expect, it, vi } from 'vitest'
import type { AppPeople } from '../better-auth/organizations/app-people'
import { change as changeOf } from './testing/chat-models'
import { appRelayAudience } from './app-audience'
import { relayModels } from './relay-models'

const model = resource('rooms').table('rooms').fields({
  id: f.integer(),
  member_ids: f.json().optional(),
}).primaryKey((r) => r.id).live().toModel()

const models = relayModels({ channels: { rooms: { members: { field: 'member_ids', organization: 'when-null' } } } }, [model], true)
const db = {} as never
const change = changeOf('rooms', 'create', { after: { id: 1, member_ids: null } })
const peopleOf = (options: Partial<Pick<AppPeople, 'scope' | 'eligible' | 'has' | 'list' | 'sessionUsers'>> = {}) => ({
  scope: async () => undefined,
  available: async () => true,
  eligible: async () => [],
  has: async () => true,
  list: async () => [],
  sessionUsers: async () => [],
  ...options,
})

describe('app-wide relay membership', () => {
  it('adds accounts in keyset pages when a channel becomes app-wide', async () => {
    const first = Array.from({ length: 250 }, (_, i) => ({ id: `user-${i}`, name: null, image: null }))
    const list = vi.fn<AppPeople['list']>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce([{ id: 'outside-first-page', name: null, image: null }])
    const people = peopleOf({ list })
    const queue = vi.fn(async () => {})
    const audience = appRelayAudience(people, models, 'configured-id', db)

    expect(await audience.moveChannel(db, change, queue)).toBe(true)
    expect(list.mock.calls.map(([page]) => page)).toEqual([{ limit: 250 }, { after: 'user-249', limit: 250 }])
    expect(queue).toHaveBeenNthCalledWith(1, db, [
      { kind: 'add', channel: 'rooms/1', users: first.map(({ id }) => id) },
      expect.objectContaining({ event: 'joined', payload: { channel: 'rooms/1' } }),
    ])
    expect(queue).toHaveBeenNthCalledWith(2, db, [
      { kind: 'add', channel: 'rooms/1', users: ['outside-first-page'] },
      expect.objectContaining({ event: 'joined', payload: { channel: 'rooms/1' } }),
    ])
  })

  it('withdraws everyone except the named eligible members when the channel goes private', async () => {
    const list = vi.fn<AppPeople['list']>().mockResolvedValue([
      { id: 'kept', name: null, image: null },
      { id: 'left', name: null, image: null },
    ])
    const people = peopleOf({ list })
    const queue = vi.fn(async () => {})
    const audience = appRelayAudience(people, models, 'configured-id', db)
    await audience.moveChannel(db, { ...change, operation: 'update', before: change.after!, after: { id: 1, member_ids: ['kept', 'banned'] } }, queue)
    expect(queue).toHaveBeenCalledExactlyOnceWith(db, [{ kind: 'remove', channel: 'rooms/1', users: ['left'] }])
  })

  it('leaves membership alone on a normal app-wide channel update', async () => {
    const list = vi.fn<AppPeople['list']>()
    const audience = appRelayAudience(peopleOf({ list }), models, 'configured-id', db)
    const queue = vi.fn(async () => {})
    expect(await audience.moveChannel(db, { ...change, operation: 'update', before: change.after! }, queue)).toBe(true)
    expect(list).not.toHaveBeenCalled()
    expect(queue).not.toHaveBeenCalled()
  })

  it('moves explicitly listed members when a private channel changes tenants', async () => {
    const privateRoom = resource('rooms').table('rooms').fields({ id: f.integer(), owner: f.text().optional(), member_ids: f.json() })
      .primaryKey((r) => r.id).tenant((r) => r.owner).live().toModel()
    const models = relayModels({ channels: { rooms: { members: { field: 'member_ids' } } } }, [privateRoom], true)
    const audience = appRelayAudience(peopleOf({ scope: async () => 'null', eligible: async () => ['kept'] }), models, 'configured-id', db)
    const queue = vi.fn(async () => {})
    const inside = { id: 1, owner: 'null', member_ids: ['kept', 'withdrawn'] }
    const outside = { ...inside, owner: null }
    await audience.moveChannel(db, changeOf('rooms', 'update', { before: inside, after: outside }), queue)
    await audience.moveChannel(db, changeOf('rooms', 'update', { before: outside, after: inside }), queue)
    expect(queue).toHaveBeenNthCalledWith(1, db, [{ kind: 'remove', channel: 'rooms/1', users: ['kept', 'withdrawn'] }])
    expect(queue).toHaveBeenNthCalledWith(2, db, [
      { kind: 'add', channel: 'rooms/1', users: ['kept'] },
      expect.objectContaining({ event: 'joined', payload: { channel: 'rooms/1' } }),
    ])
  })

  it('removes a moving shared channel from open sockets even when a session has lost eligibility', async () => {
    const room = resource('rooms').table('rooms').fields({ id: f.integer(), owner: f.text(), member_ids: f.json().optional() })
      .primaryKey((r) => r.id).tenant((r) => r.owner).live().toModel()
    const models = relayModels({ channels: { rooms: { members: { field: 'member_ids', organization: 'when-null' } } } }, [room], true)
    const list = vi.fn<AppPeople['list']>().mockResolvedValue([{ id: 'kept', name: null, image: null }])
    const sessionUsers = vi.fn<AppPeople['sessionUsers']>().mockResolvedValue(['kept', 'withdrawn'])
    const audience = appRelayAudience(peopleOf({ scope: async () => 'inside', list, sessionUsers }), models, 'configured-id', db)
    const queue = vi.fn(async () => {})
    const before = { id: 1, owner: 'inside', member_ids: null }
    await audience.moveChannel(db, changeOf('rooms', 'update', { before, after: { ...before, owner: 'outside' } }), queue)
    expect(sessionUsers).toHaveBeenCalledExactlyOnceWith(undefined, 250, db)
    expect(list).not.toHaveBeenCalled()
    expect(queue).toHaveBeenCalledExactlyOnceWith(db, [{ kind: 'remove', channel: 'rooms/1', users: ['kept', 'withdrawn'] }])
  })

  it('uses the pinned organization or configured app id for presence and excludes accounts outside the audience', async () => {
    const eligible = vi.fn<AppPeople['eligible']>().mockResolvedValue(['kept'])
    const pin = vi.fn<AppPeople['scope']>().mockResolvedValueOnce('pinned').mockResolvedValueOnce(undefined)
    const audience = appRelayAudience(peopleOf({ scope: pin, eligible }), models, 'configured-id', db)
    const ids = ['kept', 'banned']
    expect((await audience.presence(db, ids)).organizations).toEqual(new Map([['kept', ['pinned']]]))
    expect((await audience.presence(db, ids)).organizations).toEqual(new Map([['kept', ['configured-id']]]))
    expect(eligible).toHaveBeenCalledWith(ids, db)
  })
})
