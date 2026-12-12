import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import type { Run } from '../recording'
import { substituter } from './substitute'

// Two runs of one statement, as the recorder writes them: each value of the run differs, each constant does not.
const runOf = (context: Run['context'], params: (string | null)[]): Run => ({ startedAt: '2026-01-01T00:00:00.000Z', context, status: 200, statements: [{ sql: 'X', params }] })
const userA = '3f4d1a87-f467-407b-a2a8-65afde03bcdc'
const userB = '8cb2d164-26e9-45ec-bb89-365621dbd5d9'
const now = new Date('2026-06-01T12:00:00.000Z')

describe('the parameters of a recorded statement, for a replay', () => {
  it("keeps the runs' constants and puts the replay's user, email and session in place of the runs'", () => {
    const a = runOf({ email: 'a@example.com', userId: userA, sessionId: '11111111-1111-1111-1111-111111111111' }, ['authenticated', null, 'a@example.com', userA, '11111111-1111-1111-1111-111111111111'])
    const b = runOf({ email: 'b@example.com', userId: userB, sessionId: '22222222-2222-2222-2222-222222222222' }, ['authenticated', null, 'b@example.com', userB, '22222222-2222-2222-2222-222222222222'])
    expect(substituter([a, b], { email: 'ada@example.com', userId: 'ada-id', sessionId: 'session' }, now)(0)).toEqual(['authenticated', null, 'ada@example.com', 'ada-id', 'session'])
  })

  it('moves times by how long ago the run was, to the microsecond, and makes ids and tokens anew, the same where the run used the same', () => {
    const a = runOf({ email: 'a@example.com', userId: userA }, ['2026-01-02 00:00:00.123456+00', '2026-01-01 00:00:01.5', 'aaaaaaaa-0000-4000-8000-000000000000', 'abc123', 'abc123'])
    const b = runOf({ email: 'b@example.com', userId: userB }, ['2026-01-02 00:00:03.000001+00', '2026-01-01 00:00:02', 'bbbbbbbb-0000-4000-8000-000000000000', 'xyz789', 'xyz789'])
    const [banned, created, id, token, again] = substituter([a, b], { email: 'ada@example.com', userId: 'ada-id' }, now)(0) as string[]
    expect([banned, created]).toEqual(['2026-06-02 12:00:00.123456+00', '2026-06-01 12:00:01.500'])
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(id).not.toBe('aaaaaaaa-0000-4000-8000-000000000000')
    expect(token).toMatch(/^[0-9a-z]{6}$/)
    expect(again).toBe(token)
  })

  it('hashes the replay password as the recorded hash is made', () => {
    const hash = (password: string) => bcrypt.hashSync(password, bcrypt.genSaltSync(4).replace('$2b$', '$2a$'))
    const a = runOf({ email: 'a@example.com', userId: userA, password: 'pass-a' }, [hash('pass-a')])
    const b = runOf({ email: 'b@example.com', userId: userB, password: 'pass-b' }, [hash('pass-b')])
    const [made] = substituter([a, b], { email: 'ada@example.com', userId: 'ada-id', password: 'ada-password' }, now)(0) as string[]
    expect(made).toMatch(/^\$2a\$04\$/)
    expect(bcrypt.compareSync('ada-password', made!)).toBe(true)
  })

  it('writes the metadata sent over the user metadata from before, under what the action changed', () => {
    const meta = (user: string, email: string, name: string, data: object) => JSON.stringify({ sub: user, email, full_name: name, email_verified: true, ...data })
    const a = runOf({ email: 'a@example.com', userId: userA, data: { role: 'admin' }, before: { sub: userA, email: 'a@example.com', full_name: 'A', email_verified: false } }, [meta(userA, 'a@example.com', 'A', { role: 'admin' })])
    const b = runOf({ email: 'b@example.com', userId: userB, data: { role: 'editor' }, before: { sub: userB, email: 'b@example.com', full_name: 'B', email_verified: false } }, [meta(userB, 'b@example.com', 'B', { role: 'editor' })])
    const [written] = substituter([a, b], { email: 'ada@example.com', userId: 'ada-id', data: { role: 'owner' }, before: { full_name: 'Ada', theme: 'dark', email_verified: false } }, now)(0) as string[]
    expect(JSON.parse(written!)).toEqual({ full_name: 'Ada', theme: 'dark', email_verified: true, role: 'owner' })
  })

  it('refuses a value of the run the replay has nothing for', () => {
    const a = runOf({ email: 'a@example.com', userId: userA }, [userA])
    const b = runOf({ email: 'b@example.com', userId: userB }, [userB])
    expect(() => substituter([a, b], { email: 'ada@example.com' }, now)(0)).toThrow('The replay has no userId')
  })
})
