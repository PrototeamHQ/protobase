import { describe, expect, it } from 'vitest'
import { maxCommandUsers } from './command-users'
import { presenceCommands, presencePeople } from './presence-commands'
import { relayModels } from './relay-models'
import { change, chatModels, chatPresence, chatRelay } from './testing/chat-models'

const models = relayModels({ ...chatRelay, presence: chatPresence }, chatModels())
const offline = change('presences', 'update', { before: { user_id: 'u1', status: 'online', since: '2026-11-21T10:00:00.000Z' }, after: { user_id: 'u1', status: 'offline', since: '2026-11-21T11:00:00.000Z' } })
const message = change('messages', 'create', { after: { id: 1, conversation_id: 7, body: 'Hi' } })
const payload = { user: 'u1', status: 'offline', at: '2026-11-21T11:00:00.000Z' }

describe('presencePeople', () => {
  it('names the people whose presence a batch changes, each once', () => {
    expect(presencePeople(models, [offline, message, offline])).toEqual(['u1'])
  })

  it('names no one when the relay reports no presence', () => {
    expect(presencePeople(relayModels(chatRelay, chatModels()), [offline])).toEqual([])
  })
})

describe('presenceCommands', () => {
  it("publishes a person's new presence on people to those who share a channel with them", () => {
    expect(presenceCommands(models, [offline, message], { coMembers: new Map([['u1', ['u1', 'u2']]]), organizations: new Map() })).toEqual([
      { kind: 'publish', id: `${offline.sequence}:people`, channel: 'people', users: ['u1', 'u2'], event: 'presence_changed', payload },
    ])
  })

  it("publishes it once on each of their organizations' people channels, naming no one", () => {
    expect(presenceCommands(models, [offline], { coMembers: new Map(), organizations: new Map([['u1', ['acme', 'globex']]]) })).toEqual([
      { kind: 'publish', id: `${offline.sequence}:people/acme`, channel: 'people/acme', event: 'presence_changed', payload },
      { kind: 'publish', id: `${offline.sequence}:people/globex`, channel: 'people/globex', event: 'presence_changed', payload },
    ])
  })

  it('lists many who share a channel in several publishes of at most maxCommandUsers, each with its own id', () => {
    const people = Array.from({ length: maxCommandUsers + 1 }, (_, index) => `u${index}`)
    const commands = presenceCommands(models, [offline], { coMembers: new Map([['u1', people]]), organizations: new Map() })
    expect(commands.map((command) => [command.id, command.users?.length])).toEqual([
      [`${offline.sequence}:people`, maxCommandUsers],
      [`${offline.sequence}:people:1`, 1],
    ])
  })

  it('publishes nothing for a person with no audience', () => {
    expect(presenceCommands(models, [offline], { coMembers: new Map(), organizations: new Map() })).toEqual([])
  })
})
