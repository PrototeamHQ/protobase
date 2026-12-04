import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { describe, expect, it } from 'vitest'
import { countingLimiter } from '../limits/testing/counting-limiter'
import { betterAuthOptions, type CreateAuthOptions } from './create-auth'
import { roleDefinitions } from './organizations/role-definitions'

const base: CreateAuthOptions = { database: undefined, baseURL: 'https://admin.example.com', secret: 'test-secret-test-secret-test-secret-1234' }
const password = 'correct horse battery'

// Better Auth with Protobase's options on a store in memory, with one signed-in user, counting in `limiter`.
const setUp = async () => {
  const counted = countingLimiter()
  const store: Record<string, Record<string, unknown>[]> = { user: [], account: [], session: [], verification: [], sign_in_policy: [], jwks: [] }
  const auth = betterAuth({ ...betterAuthOptions(base, { roles: ['admin', 'user'], definitions: roleDefinitions(), defaultRole: 'user', limiter: counted.limiter }), database: memoryAdapter(store) })
  const { user } = await auth.api.createUser({ body: { email: 'ana@example.com', password, name: 'Ana', role: 'user' } })
  const signedIn = await auth.api.signInEmail({ body: { email: 'ana@example.com', password }, returnHeaders: true })
  const headers = new Headers({ cookie: signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ') })
  return { auth, user, headers, keys: counted.keys }
}

describe('the current-password checks', () => {
  it("take the account's key of the limiter before the password is compared, a right one too", async () => {
    const { auth, user, headers, keys } = await setUp()
    await auth.api.verifyPassword({ body: { password }, headers })
    await expect(auth.api.verifyPassword({ body: { password: 'wrong password' }, headers })).rejects.toMatchObject({ status: 'BAD_REQUEST' })
    expect(keys.filter((key) => key.startsWith('password-checks|'))).toEqual([`password-checks|${user.id}`, `password-checks|${user.id}`])
  })

  it('refuse the sixth check of a minute with 429 TOO_MANY_PASSWORD_CHECKS and the seconds to wait', async () => {
    const { auth, headers } = await setUp()
    for (let check = 0; check < 5; check++) await auth.api.verifyPassword({ body: { password }, headers })
    await expect(auth.api.verifyPassword({ body: { password }, headers })).rejects.toMatchObject({
      statusCode: 429,
      body: expect.objectContaining({ code: 'TOO_MANY_PASSWORD_CHECKS' }),
      headers: expect.objectContaining({ 'X-Retry-After': '60' }),
    })
  })
})
