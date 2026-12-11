import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@protobase/client'
import { storagePushChoices, type PushChoice } from './push-choices'
import { PushChoiceNotStored } from './push-failure'
import { pushFlow, type PushUser } from './push-flow'
import type { PushDevice, PushPermission, PushProvider } from './push-provider'
import type { PushRecord } from './push-records'

const alice: PushUser = { id: 'alice', own: true }
const bob: PushUser = { id: 'bob', own: true }
const conflict = (slug: string) => new ApiError({ type: `urn:protobase:problem:${slug}`, title: 'Conflict', status: 409 })
const refusedByService = () => Object.assign(new Error('no valid aps-environment entitlement string found for application'), { name: 'PushRegistrationError' })

type Options = {
  detect?: boolean
  permission?: PushPermission
  /** What the person answers when asked. */
  answer?: PushPermission
  record?: PushRecord
  choices?: Record<string, PushChoice>
  /** The device cannot store what users chose. */
  unwritable?: boolean
  /** The provider's `register` fails with this. */
  registerError?: Error
  /** The server's answer to each registration, by attempt. */
  serverAnswers?: Array<Error | undefined>
  /** The provider never answers `unregister`. */
  silentUnregister?: boolean
  /** The provider's `unregister` fails. */
  unregisterFails?: boolean
  /** The server fails to remove a device. */
  removeFails?: boolean
  /** The provider's `register` waits for this. */
  registerWaits?: Promise<void>
  /** The record cannot be written once it names a device it did not name before. */
  deviceUnwritable?: boolean
  /** The record cannot be read. */
  recordUnreadable?: boolean
}

// A provider that hands out a fresh token after each `unregister`, the record, the choices and the server, writing every
// call that leaves the page, in order, to `log`.
const setup = (options: Options = {}) => {
  const log: string[] = []
  const reported: unknown[] = []
  let permission = options.permission ?? 'granted'
  let record = options.record
  let generation = 1
  let attempts = 0
  let signedIn: PushUser | undefined = alice
  let detected = 0
  const stored = new Map<string, string>()
  const choices = storagePushChoices(() => ({
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => {
      if (options.unwritable) throw new Error('The quota is used up')
      stored.set(key, value)
    },
  }))
  for (const [id, choice] of Object.entries(options.choices ?? {})) choices.set(id, choice)
  const provider: PushProvider = {
    detect: async () => {
      detected += 1
      return options.detect ?? true
    },
    permission: async () => permission,
    requestPermission: async () => {
      log.push('ask')
      if (permission === 'prompt') permission = options.answer ?? 'granted'
      return permission
    },
    register: async () => {
      log.push(`register token-${generation}`)
      await options.registerWaits
      if (options.registerError) throw options.registerError
      return { token: `token-${generation}`, device: { kind: 'relay', handle: `handle-${generation}` } }
    },
    unregister: () => {
      log.push('unregister')
      generation += 1
      if (options.unregisterFails) return Promise.reject(new Error('The plugin is gone'))
      return options.silentUnregister ? new Promise(() => {}) : Promise.resolve()
    },
  }
  const flow = pushFlow({
    provider,
    records: {
      read: async () => {
        if (options.recordUnreadable) throw new Error('IndexedDB is blocked')
        return record
      },
      write: async (next) => {
        if (options.deviceUnwritable && next.deviceId && next.deviceId !== options.record?.deviceId) throw new Error('The quota is used up')
        record = next
      },
      clear: async () => void (record = undefined),
    },
    choices,
    devices: {
      register: async (device) => {
        const answer = options.serverAnswers?.[attempts]
        attempts += 1
        const { handle } = device as Extract<PushDevice, { kind: 'relay' }>
        log.push(`save ${handle} for ${device.userId}${record ? ' after the record' : ''}`)
        if (answer) throw answer
        return { id: `device-${handle}`, kind: 'relay', createdAt: '', lastSeenAt: '' }
      },
      remove: async (id) => {
        log.push(`remove ${id}`)
        if (options.removeFails) throw new Error('The server is down')
      },
    },
    user: () => signedIn,
    userAgent: 'Phone',
    appName: async () => 'Shop',
    report: (error) => reported.push(error),
    waitMs: 10,
  })
  return { flow, log, reported, record: () => record, choices, detects: () => detected, signIn: (user: PushUser | undefined) => (signedIn = user) }
}

describe('pushFlow turning push on', () => {
  it('asks, registers at the provider and saves the device for the signed-in user', async () => {
    const { flow, log, record } = setup({ permission: 'prompt' })
    expect(await flow.turnOn()).toBe('on')
    expect(log).toEqual(['ask', 'register token-1', 'save handle-1 for alice after the record'])
    expect(record()).toEqual({ userId: 'alice', endpoint: 'token-1', appName: 'Shop', deviceId: 'device-handle-1' })
    expect(await flow.state()).toBe('on')
  })

  it('registers nothing when the person refuses, and then answers blocked', async () => {
    const { flow, log } = setup({ permission: 'prompt', answer: 'denied' })
    expect(await flow.turnOn()).toBe('blocked')
    expect(log).toEqual(['ask'])
  })

  it('does nothing for a visitor or staff signed in as the user', async () => {
    const { flow, log, signIn } = setup()
    signIn({ id: 'alice', own: false })
    expect(await flow.turnOn()).toBe('off')
    signIn(undefined)
    expect(await flow.turnOn()).toBe('off')
    expect(log).toEqual([])
  })

  it('answers unsupported where the provider has no push', async () => {
    const { flow, log } = setup({ detect: false })
    expect(await flow.state()).toBe('unsupported')
    expect(await flow.turnOn()).toBe('unsupported')
    expect(log).toEqual(['ask'])
  })

  it('ends the registration when someone else signed in while it waited', async () => {
    const { flow, log, record, signIn } = setup()
    const turning = flow.turnOn()
    signIn(bob)
    expect(await turning).toBe('off')
    expect(log).toEqual(['ask', 'register token-1', 'unregister'])
    expect(record()).toBeUndefined()
  })

  it('tries one fresh registration when another user holds the token, then fails with the refusal', async () => {
    const once = setup({ serverAnswers: [conflict('device-held')] })
    expect(await once.flow.turnOn()).toBe('on')
    expect(once.log).toEqual(['ask', 'register token-1', 'save handle-1 for alice after the record', 'unregister', 'register token-2', 'save handle-2 for alice after the record'])
    const twice = setup({ serverAnswers: [conflict('device-held'), conflict('device-held')] })
    await expect(twice.flow.turnOn()).rejects.toMatchObject({ slug: 'device-held' })
    expect(twice.record()).toBeUndefined()
  })

  it('reports the push service refusing the app once, ends the registration and fails with it', async () => {
    const refusal = refusedByService()
    const { flow, log, reported } = setup({ registerError: refusal })
    await expect(flow.turnOn()).rejects.toBe(refusal)
    expect(reported).toEqual([refusal])
    expect(log).toEqual(['ask', 'register token-1', 'unregister'])
  })

  it('still fails with the refusal when ending the registration fails or never answers', async () => {
    for (const cleanup of [{ unregisterFails: true }, { silentUnregister: true }]) {
      const refusal = refusedByService()
      await expect(setup({ registerError: refusal, ...cleanup }).flow.turnOn()).rejects.toBe(refusal)
    }
  })
})

describe('pushFlow turning push off', () => {
  it('ends the registration at the provider, removes the device and keeps it off for that user', async () => {
    const { flow, log, record, choices } = setup()
    await flow.turnOn()
    log.length = 0
    await flow.turnOff({ chosen: true })
    expect(log).toEqual(['unregister', 'remove device-handle-1'])
    expect(record()).toBeUndefined()
    expect(choices.of('alice')).toBe('off')
  })

  it('still turns push off when the device cannot store the choice, saying so', async () => {
    const { flow, record } = setup({ unwritable: true })
    await flow.turnOn()
    await expect(flow.turnOff({ chosen: true })).rejects.toBeInstanceOf(PushChoiceNotStored)
    expect(record()).toBeUndefined()
  })

  it('says so when the server cannot remove the device, keeping it for the next turn-off, but signs out regardless', async () => {
    const chosen = setup({ removeFails: true, record: { userId: 'alice', endpoint: 'token-1', deviceId: 'device-1' } })
    await expect(chosen.flow.turnOff({ chosen: true })).rejects.toThrow('The server is down')
    expect(chosen.record()).toMatchObject({ deviceId: 'device-1' })
    const signingOut = setup({ removeFails: true, record: { userId: 'alice', endpoint: 'token-1', deviceId: 'device-1' } })
    await expect(signingOut.flow.turnOff()).resolves.toBeUndefined()
  })

  it('goes on when the record cannot be read, still ending the registration at the provider', async () => {
    const { flow, log } = setup({ recordUnreadable: true })
    await flow.turnOff()
    expect(log).toEqual(['unregister'])
  })

  it('goes on after waiting briefly on a provider that does not answer', async () => {
    const { flow, record } = setup({ silentUnregister: true, record: { userId: 'alice', endpoint: 'token-1', deviceId: 'device-1' } })
    await flow.turnOff()
    expect(record()).toBeUndefined()
  })

  it('forgets push for a session already over, without asking the server', async () => {
    const { flow, log } = setup({ record: { userId: 'alice', endpoint: 'token-1', deviceId: 'device-1' } })
    await flow.forget()
    expect(log).toEqual(['unregister'])
  })
})

describe('pushFlow taking a user in', () => {
  it('registers no one by itself who never turned push on here, without asking the provider anything', async () => {
    const { flow, log, detects } = setup()
    await flow.adopt(alice)
    expect(log).toEqual([])
    expect(detects()).toBe(0)
  })

  it('registers by itself, never asking, a user who turned push on here before', async () => {
    const { flow, log } = setup({ choices: { alice: 'on' } })
    await flow.adopt(alice)
    expect(log).toEqual(['register token-1', 'save handle-1 for alice after the record'])
  })

  it('keeps push off for a user who turned it off here, removing a registration left behind', async () => {
    const { flow, log } = setup({ choices: { alice: 'off' }, record: { userId: 'alice', endpoint: 'token-1', deviceId: 'device-1' } })
    await flow.adopt(alice)
    expect(log).toEqual(['unregister', 'remove device-1'])
  })

  it('drops a registration of another user', async () => {
    const { flow, log, record } = setup({ record: { userId: 'bob', endpoint: 'token-1', deviceId: 'device-1' } })
    await flow.adopt(alice)
    expect(log).toEqual(['unregister'])
    expect(record()).toBeUndefined()
  })

  it("registers the user's current token again, removing the device of an older one", async () => {
    const { flow, log } = setup({ record: { userId: 'alice', endpoint: 'token-0', deviceId: 'device-0' } })
    await flow.adopt(alice)
    expect(log).toEqual(['register token-1', 'save handle-1 for alice after the record', 'remove device-0'])
  })

  it('removes a new device again when the record cannot keep it, keeping the one it held', async () => {
    const fresh = setup({ deviceUnwritable: true, choices: { alice: 'on' } })
    await expect(fresh.flow.adopt(alice)).rejects.toThrow('The quota is used up')
    expect(fresh.log.at(-1)).toBe('remove device-handle-1')
    const held = setup({ deviceUnwritable: true, record: { userId: 'alice', endpoint: 'token-0', deviceId: 'device-0' } })
    await expect(held.flow.adopt(alice)).rejects.toThrow('The quota is used up')
    expect(held.log).not.toContain('remove device-0')
    expect(held.record()).toMatchObject({ deviceId: 'device-0' })
  })

  it('lets the user turning push off win over a registration under way', async () => {
    let registered = () => {}
    const { flow, log, record } = setup({ choices: { alice: 'on' }, registerWaits: new Promise((resolve) => (registered = resolve)) })
    const adopting = flow.adopt(alice)
    await vi.waitFor(() => expect(log).toEqual(['register token-1']))
    await flow.turnOff({ chosen: true })
    registered()
    await adopting
    expect(log).toEqual(['register token-1', 'unregister', 'unregister'])
    expect(record()).toBeUndefined()
  })

  it('drops the registration and its device when the permission was taken back', async () => {
    const { flow, log } = setup({ permission: 'denied', record: { userId: 'alice', endpoint: 'token-1', deviceId: 'device-1' } })
    await flow.adopt(alice)
    expect(log).toEqual(['unregister', 'remove device-1'])
  })

  it('keeps the registration it holds when the push service refuses to renew it, reporting the refusal', async () => {
    const refusal = refusedByService()
    const held = { userId: 'alice', endpoint: 'token-0', deviceId: 'device-0' }
    const { flow, log, reported, record } = setup({ registerError: refusal, record: held })
    await flow.adopt(alice)
    expect(reported).toEqual([refusal])
    expect(log).toEqual(['register token-1'])
    expect(record()).toEqual(held)
  })

  it('drops the registration and its device when the server gives the token to another user, even when unregistering fails', async () => {
    const { flow, log, record } = setup({ serverAnswers: [conflict('device-held')], unregisterFails: true, record: { userId: 'alice', endpoint: 'token-0', deviceId: 'device-0' } })
    await flow.adopt(alice)
    expect(log).toContain('remove device-0')
    expect(record()).toBeUndefined()
  })
})
