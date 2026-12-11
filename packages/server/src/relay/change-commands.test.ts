import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { audienceChannels, changeCommands, noticedChannels, openChannels } from './change-commands'
import { relayModels } from './relay-models'
import { change, chatModels, chatRelay } from './testing/chat-models'

const models = relayModels(chatRelay, chatModels())
const roomMembers = resource('room_members').table('room_members')
  .fields({ id: f.integer(), room_id: f.relation('rooms').filterable(), conversation_id: f.relation('conversations').filterable(), user_id: f.text() })
  .primaryKey((r) => r.id)
  .live()
  .toModel()
// The open channels whose records are public: none, or the lobby.
const none = new Set<string>()
const lobby = new Set(['rooms/1'])

describe('changeCommands', () => {
  it('notices a message on its conversation to everyone joined to it, with its mentions and no list of people', () => {
    const message = change('messages', 'create', { after: { id: 42, conversation_id: 7, body: 'Hi @u2', mentions: ['u2'] } })
    expect(changeCommands(models, [message], none)).toEqual([
      {
        kind: 'publish',
        id: `${message.sequence}:conversations/7`,
        channel: 'conversations/7',
        event: 'change',
        payload: { kind: 'create', resource: 'messages', key: '42', channel: 'conversations/7', mentions: ['u2'] },
      },
    ])
  })

  it('notices a record of an open channel to everyone joined to it', () => {
    const post = change('posts', 'update', { before: { id: 3, room_id: 1, body: 'a' }, after: { id: 3, room_id: 1, body: 'b' } })
    expect(changeCommands(models, [post], lobby)).toEqual([{ kind: 'publish', id: `${post.sequence}:rooms/1`, channel: 'rooms/1', event: 'change', payload: { kind: 'update', resource: 'posts', key: '3', channel: 'rooms/1' } }])
  })

  it('adds a new member to the channel and tells them alone of it on people, before the notice, which reaches them too', () => {
    const joined = change('conversation_members', 'create', { after: { id: 1, conversation_id: 7, user_id: 'u3' } })
    const [add, told, notice] = changeCommands(models, [joined], none)
    expect(add).toEqual({ kind: 'add', channel: 'conversations/7', users: ['u3'] })
    expect(told).toEqual({ kind: 'publish', id: `${joined.sequence}:conversations/7:joined`, channel: 'people', users: ['u3'], event: 'joined', payload: { channel: 'conversations/7' } })
    expect(notice).toEqual({ kind: 'publish', id: `${joined.sequence}:conversations/7`, channel: 'conversations/7', event: 'change', payload: { kind: 'create', resource: 'conversation_members', key: '1', channel: 'conversations/7', mentions: [] } })
  })

  it('removes a member after the notice of their leaving, which reaches them too', () => {
    const left = change('conversation_members', 'delete', { before: { id: 1, conversation_id: 7, user_id: 'u3' } })
    const commands = changeCommands(models, [left], none)
    expect(commands.map((command) => command.kind)).toEqual(['publish', 'remove'])
    expect(commands[0]).toEqual({ kind: 'publish', id: `${left.sequence}:conversations/7`, channel: 'conversations/7', event: 'change', payload: { kind: 'delete', resource: 'conversation_members', key: '1', channel: 'conversations/7', mentions: [] } })
    expect(commands[1]).toEqual({ kind: 'remove', channel: 'conversations/7', users: ['u3'] })
  })

  it('takes a soft-deleted member out and an undeleted one back in', () => {
    const deleted = change('conversation_members', 'delete', { before: { id: 1, conversation_id: 7, user_id: 'u3', deleted_at: null }, after: { id: 1, conversation_id: 7, user_id: 'u3', deleted_at: '2026-11-21T00:00:00Z' } })
    const undeleted = change('conversation_members', 'undelete', { before: { id: 1, conversation_id: 7, user_id: 'u3', deleted_at: '2026-11-21T00:00:00Z' }, after: { id: 1, conversation_id: 7, user_id: 'u3', deleted_at: null } })
    expect(changeCommands(models, [deleted], none).filter((command) => command.kind !== 'publish')).toEqual([{ kind: 'remove', channel: 'conversations/7', users: ['u3'] }])
    expect(changeCommands(models, [undeleted], none).filter((command) => command.kind !== 'publish')).toEqual([{ kind: 'add', channel: 'conversations/7', users: ['u3'] }])
  })

  it('moves a member whose record moved to another conversation', () => {
    const moved = change('conversation_members', 'update', { before: { id: 1, conversation_id: 7, user_id: 'u3' }, after: { id: 1, conversation_id: 8, user_id: 'u3' } })
    const commands = changeCommands(models, [moved], none).filter((command) => command.kind !== 'publish')
    expect(commands).toEqual([
      { kind: 'add', channel: 'conversations/8', users: ['u3'] },
      { kind: 'remove', channel: 'conversations/7', users: ['u3'] },
    ])
  })

  it('notices a member who moved and changed person on each side, after the new person joins and before the old one leaves', () => {
    const moved = change('conversation_members', 'update', { before: { id: 1, conversation_id: 7, user_id: 'u3' }, after: { id: 1, conversation_id: 8, user_id: 'u4' } })
    const commands = changeCommands(models, [moved], none)
    expect(commands.map((command) => (command.kind === 'publish' ? `${command.event} ${command.channel}` : `${command.kind} ${command.channel} ${command.users.join(',')}`))).toEqual([
      'add conversations/8 u4',
      'joined people',
      'change conversations/7',
      'change conversations/8',
      'remove conversations/7 u3',
    ])
  })

  it('puts nobody in a channel with a member record created already soft-deleted', () => {
    const created = change('conversation_members', 'create', { after: { id: 1, conversation_id: 7, user_id: 'u3', deleted_at: '2026-11-21T00:00:00Z' } })
    const commands = changeCommands(models, [created], none)
    expect(commands.filter((command) => command.kind !== 'publish')).toEqual([])
    expect(commands).toMatchObject([{ kind: 'publish', channel: 'conversations/7', event: 'change' }])
  })

  it('keeps every channel resource a members resource fills current', () => {
    const relay = { ...chatRelay, channels: { ...chatRelay.channels, rooms: { members: { resource: 'room_members', channel: 'room_id', user: 'user_id' } }, conversations: { members: { resource: 'room_members', channel: 'conversation_id', user: 'user_id' } } } }
    const both = relayModels(relay, [...chatModels(), roomMembers])
    const joined = change('room_members', 'create', { after: { id: 1, room_id: 1, conversation_id: 7, user_id: 'u3' } })
    expect(changeCommands(both, [joined], none).filter((command) => command.kind !== 'publish')).toEqual([
      { kind: 'add', channel: 'conversations/7', users: ['u3'] },
      { kind: 'add', channel: 'rooms/1', users: ['u3'] },
    ])
  })

  it('notices a channel with members that has none, as only its members would ever join it', () => {
    const message = change('messages', 'create', { after: { id: 1, conversation_id: 99, body: 'x' } })
    expect(changeCommands(models, [message], none)).toEqual([
      { kind: 'publish', id: `${message.sequence}:conversations/99`, channel: 'conversations/99', event: 'change', payload: { kind: 'create', resource: 'messages', key: '1', channel: 'conversations/99', mentions: [] } },
    ])
  })

  it('notices nothing of a resource that is on no channel', () => {
    expect(changeCommands(models, [change('notes', 'create', { after: { id: 1, conversation_id: 7 } })], none)).toEqual([])
  })
})

describe('changeCommands on an open channel', () => {
  const post = (room: number) => change('posts', 'create', { after: { id: room * 10, room_id: room, body: 'a' } })
  const publishedTo = (open: ReadonlySet<string>, changes: ReturnType<typeof change>[]) => changeCommands(models, changes, open).map((command) => command.channel)

  it('publishes while its record is public, nothing while it is not, and again once it is public again', () => {
    const flipped = change('rooms', 'update', { before: { id: 1, name: 'Lobby' }, after: { id: 1, name: 'Lobby' } })
    expect(publishedTo(lobby, [post(1)])).toEqual(['rooms/1'])
    expect(publishedTo(none, [flipped])).toEqual([])
    expect(publishedTo(none, [post(1)])).toEqual([])
    expect(publishedTo(lobby, [post(1)])).toEqual(['rooms/1'])
  })

  it('decides each channel of a batch on its own record', () => {
    expect(publishedTo(lobby, [post(1), post(2)])).toEqual(['rooms/1'])
  })

  it('publishes neither change of a batch that edits a record and then makes it not public', () => {
    const edited = change('rooms', 'update', { before: { id: 2, name: 'Staff' }, after: { id: 2, name: 'Team' } })
    const hidden = change('rooms', 'update', { before: { id: 2, name: 'Team' }, after: { id: 2, name: 'Team' } })
    expect(publishedTo(lobby, [edited, hidden])).toEqual([])
  })

  it('publishes nothing of a record deleted, or created not public', () => {
    expect(publishedTo(none, [change('rooms', 'delete', { before: { id: 1, name: 'Lobby' } })])).toEqual([])
    expect(publishedTo(none, [change('rooms', 'create', { after: { id: 3, name: 'New' } })])).toEqual([])
  })

  it('still notices a channel with members beside an open one that is not public', () => {
    const message = change('messages', 'create', { after: { id: 1, conversation_id: 7, body: 'x' } })
    expect(changeCommands(models, [post(1), message], none)).toMatchObject([{ channel: 'conversations/7', event: 'change' }])
  })

  it('publishes no mentions of an open channel that is not public', () => {
    const mentioning = relayModels({ ...chatRelay, channels: { ...chatRelay.channels, rooms: { mentions: 'mentions' } } }, [
      ...chatModels().filter((model) => model.name !== 'posts'),
      resource('posts').table('posts').fields({ id: f.integer(), room_id: f.relation('rooms').filterable(), mentions: f.json().optional() }).primaryKey((r) => r.id).live().toModel(),
    ])
    const mention = change('posts', 'create', { after: { id: 1, room_id: 1, mentions: ['u9'] } })
    expect(changeCommands(mentioning, [mention], none)).toEqual([])
    expect(changeCommands(mentioning, [mention], lobby)).toMatchObject([{ channel: 'rooms/1', payload: { mentions: ['u9'] } }])
  })
})

describe('noticedChannels', () => {
  it('notices a record that moved on the channel it left and the one it joined', () => {
    const moved = change('messages', 'update', { before: { id: 1, conversation_id: 7 }, after: { id: 1, conversation_id: 8 } })
    expect(noticedChannels(models, moved)).toEqual(['conversations/7', 'conversations/8'])
  })
})

describe('audienceChannels', () => {
  it('names each channel with members a batch notices once, and no open one', () => {
    const changes = [change('messages', 'create', { after: { id: 1, conversation_id: 7 } }), change('messages', 'create', { after: { id: 2, conversation_id: 7 } }), change('posts', 'create', { after: { id: 1, room_id: 1 } })]
    expect(audienceChannels(models, changes)).toEqual(['conversations/7'])
  })
})

describe('openChannels', () => {
  it('names each channel without members a batch notices once, and no channel with members', () => {
    const changes = [change('posts', 'create', { after: { id: 1, room_id: 1 } }), change('posts', 'create', { after: { id: 2, room_id: 1 } }), change('messages', 'create', { after: { id: 1, conversation_id: 7 } })]
    expect(openChannels(models, changes)).toEqual(['rooms/1'])
  })
})
