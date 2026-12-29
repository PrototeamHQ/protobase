import { Readable } from 'node:stream'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { z } from 'zod'
import type { UsersCreateInput } from '../operations'
import type { usersCreateInput } from './create-user'
import { callOperation } from './call'

const call = (input: string, name = 'users.create') => {
  const load = vi.fn(async () => { throw new Error('private configuration') })
  return { load, answer: callOperation(name, Readable.from([input]), load) }
}

describe('callOperation', () => {
  it('accepts the published input type', () => {
    expectTypeOf<z.input<typeof usersCreateInput>>().toEqualTypeOf<UsersCreateInput>()
  })

  it('runs only registered operations', async () => {
    for (const name of ['users.delete', 'constructor', '__proto__']) {
      const { load, answer } = call('{}', name)
      expect(await answer).toEqual({ code: 'unknown_operation', error: 'Unknown operation' })
      expect(load).not.toHaveBeenCalled()
    }
  })

  it('refuses malformed or ambiguous input without loading the bundle or echoing secrets', async () => {
    const email = 'user@example.com'
    const password = 'a-long-password'
    for (const input of [
      '{"password":"private', '{}', 'null', '{"email":"invalid"}', JSON.stringify({ email, extra: true }),
      JSON.stringify({ email, password: 'short' }), JSON.stringify({ email, password, generatePassword: true }),
    ]) {
      const { load, answer } = call(input)
      expect(await answer).toEqual({ code: 'invalid_input', error: 'Expected one JSON object matching the operation input' })
      expect(load).not.toHaveBeenCalled()
    }
  })

  it('reports a bundle failure without serializing its exception', async () => {
    const { load, answer } = call('{"email":"user@example.com"}')
    expect(await answer).toEqual({ code: 'operation_failed', error: 'The operation failed' })
    expect(load).toHaveBeenCalledOnce()
  })
})
