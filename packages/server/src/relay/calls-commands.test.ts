import { describe, expect, it } from 'vitest'
import { callsCommands } from './calls-commands'
import { relayModels } from './relay-models'
import { chatModels, chatRelay } from './testing/chat-models'

const models = relayModels(chatRelay, chatModels())
const items = [{ id: 'c1', started_by: 'u1', ended_at: null, members: [] }]

describe('callsCommands', () => {
  it("publishes a record's calls on its channel to everyone joined to it, the channel's members", () => {
    expect(callsCommands(models, 'j1', { resource: 'conversations', key: '7' }, items)).toEqual([{ kind: 'publish', id: 'j1:conversations/7', channel: 'conversations/7', event: 'calls', payload: { items } }])
  })

  it('publishes nothing on an open channel, which visitors join, nor for a resource that is no channel', () => {
    expect(callsCommands(models, 'j1', { resource: 'rooms', key: '1' }, items)).toEqual([])
    expect(callsCommands(models, 'j1', { resource: 'notes', key: '3' }, items)).toEqual([])
  })
})
