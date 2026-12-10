import { describe, expect, it } from 'vitest'
import { callsCommands } from './calls-commands'
import { relayModels } from './relay-models'
import { chatModels, chatRelay } from './testing/chat-models'

const models = relayModels(chatRelay, chatModels())

describe('callsCommands', () => {
  it("tells everyone joined to a record's channel, its members, that its calls changed, without the calls", () => {
    expect(callsCommands(models, 'j1', { resource: 'conversations', key: '7' })).toEqual([{ kind: 'publish', id: 'j1:conversations/7', channel: 'conversations/7', event: 'calls', payload: {} }])
  })

  it('publishes nothing on an open channel, which visitors join, nor for a resource that is no channel', () => {
    expect(callsCommands(models, 'j1', { resource: 'rooms', key: '1' })).toEqual([])
    expect(callsCommands(models, 'j1', { resource: 'notes', key: '3' })).toEqual([])
  })
})
