import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { askTokenRole } from './ask'

describe('the token role prompt', () => {
  const roles = ['admin', 'sales']

  it('lists the roles and reads a choice from the terminal', async () => {
    const input = Object.assign(new PassThrough(), { isTTY: true })
    const stderr = new PassThrough()
    const answer = askTokenRole(roles, input, stderr)
    expect(stderr.read().toString()).toBe('Role (admin, sales): ')
    input.end(' sales\n')
    expect(await answer).toBe('sales')
  })

  it('requires --role and lists the choices without a terminal', async () => {
    await expect(askTokenRole(roles, new PassThrough())).rejects.toThrow('Without a terminal, pass --role with one of admin, sales')
  })
})
