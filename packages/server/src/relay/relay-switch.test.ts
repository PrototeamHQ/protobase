import { describe, expect, it, vi } from 'vitest'
import { f, resource, type ViewModel } from '@protobase/schema'
import { appRelaySettings, readRelaySwitch } from './relay-switch'
import { chatRelay, conversationView, directsModel } from './testing/chat-models'

describe('readRelaySwitch', () => {
  it('takes true and false, and is off when unset or empty', () => {
    expect(readRelaySwitch({ PROTOBASE_REALTIME_RELAY_ENABLED: 'true' })).toBe(true)
    expect(readRelaySwitch({ PROTOBASE_REALTIME_RELAY_ENABLED: 'false' })).toBe(false)
    expect(readRelaySwitch({})).toBe(false)
    expect(readRelaySwitch({ PROTOBASE_REALTIME_RELAY_ENABLED: '' })).toBe(false)
  })

  it('refuses any other value, naming the variable and what it takes', () => {
    for (const value of ['1', 'on', 'yes', 'TRUE', ' true']) expect(() => readRelaySwitch({ PROTOBASE_REALTIME_RELAY_ENABLED: value })).toThrow(`PROTOBASE_REALTIME_RELAY_ENABLED must be true or false, not "${value}"`)
  })
})

describe('appRelaySettings', () => {
  const noLog = () => {}
  const appOf = (views: ViewModel[]) => ({ views, models: [directsModel()], signIn: true })
  const { url, app, apiKey, ticketKey, ...ownOptions } = chatRelay
  const env = { PROTOBASE_REALTIME_RELAY_URL: url, PROTOBASE_REALTIME_RELAY_APP: app, PROTOBASE_REALTIME_RELAY_API_KEY: apiKey, PROTOBASE_REALTIME_RELAY_TICKET_KEY: ticketKey }

  it("leaves the relay off without the config's realtime.relay or the switch, the platform's address set or not", () => {
    expect(appRelaySettings(undefined, env, appOf([]), noLog)).toBeUndefined()
    expect(appRelaySettings(undefined, { ...env, PROTOBASE_REALTIME_RELAY_ENABLED: 'false' }, appOf([conversationView('directs', { members: 'members' })]), noLog)).toBeUndefined()
  })

  it("keeps a config's realtime.relay on whatever the switch says", () => {
    for (const PROTOBASE_REALTIME_RELAY_ENABLED of [undefined, 'true', 'false']) expect(appRelaySettings(ownOptions, { ...env, PROTOBASE_REALTIME_RELAY_ENABLED }, appOf([]), noLog)).toEqual({ ...chatRelay, socketUrl: '/api/realtime/socket' })
  })

  it('moves an app without realtime.relay on the switch, with the channels its conversation pages derive', () => {
    const views = [conversationView('directs', { members: 'members', typing: true })]
    expect(appRelaySettings(undefined, { ...env, PROTOBASE_REALTIME_RELAY_ENABLED: 'true' }, appOf(views), noLog)).toEqual({ url, socketUrl: '/api/realtime/socket', app, apiKey, ticketKey, channels: { directs: { members: { field: 'members' } } } })
  })

  it('derives the channels of a realtime.relay without them, as the switch does', () => {
    const views = [conversationView('directs', { members: 'members' })]
    expect(appRelaySettings({}, env, appOf(views), noLog)?.channels).toEqual({ directs: { members: { field: 'members' } } })
  })

  it('moves an app with sign-in and a live resource on the switch, without channels', () => {
    expect(appRelaySettings(undefined, { ...env, PROTOBASE_REALTIME_RELAY_ENABLED: 'true' }, appOf([conversationView('directs')]), noLog)?.channels).toEqual({})
  })

  it('moves an app without sign-in on the switch for its live resources, with no channels', () => {
    expect(appRelaySettings(undefined, { ...env, PROTOBASE_REALTIME_RELAY_ENABLED: 'true' }, { ...appOf([]), signIn: false }, noLog)?.channels).toEqual({})
  })

  it('leaves the relay off on the switch for an app with no live resource, with or without sign-in, and says why', () => {
    const on = { ...env, PROTOBASE_REALTIME_RELAY_ENABLED: 'true' }
    const log = vi.fn()
    const notes = resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id).toModel()
    expect(appRelaySettings(undefined, on, { views: [], models: [notes], signIn: true }, log)).toBeUndefined()
    expect(appRelaySettings(undefined, on, { views: [], models: [notes], signIn: false }, log)).toBeUndefined()
    expect(log.mock.calls).toEqual([
      ['PROTOBASE_REALTIME_RELAY_ENABLED is true, but the relay stays off: the app has no realtime.relay, and no live resource for the relay to serve'],
      ['PROTOBASE_REALTIME_RELAY_ENABLED is true, but the relay stays off: the app has no realtime.relay, and no live resource for the relay to serve'],
    ])
  })

  it('refuses a switch that is neither true nor false, with realtime.relay too', () => {
    expect(() => appRelaySettings(ownOptions, { ...env, PROTOBASE_REALTIME_RELAY_ENABLED: 'on' }, appOf([]), noLog)).toThrow('PROTOBASE_REALTIME_RELAY_ENABLED must be true or false, not "on"')
  })
})
