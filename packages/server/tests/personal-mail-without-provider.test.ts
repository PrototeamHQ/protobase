import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PersonalMailError } from '../src/personal-mail/personal-mail-error'
import { mcpStores, serveMcp, type McpStores } from './support/mcp-app'

// Real scrypt hashing runs on this thread, CPU work a busy machine stretches past 5 s.
vi.setConfig({ testTimeout: 30_000 })

let stores: McpStores
beforeAll(async () => { stores = await mcpStores() })
afterAll(async () => { await stores.fixture.db.destroy() })

// Gmail named, as the app's config always does, on a server without Google's credentials in its environment.
const withoutGoogle = { personalMail: ['gmail' as const], encryptOAuthTokens: true }

describe('personal mail on a server without its sign-in provider', () => {
  it('starts, offers no mailbox to link, and refuses to send as not set up', async () => {
    const app = await serveMcp(stores, { auth: withoutGoogle })

    const status = (await (await app.request('/api/auth/status', {})).json()) as Record<string, unknown>
    expect(status).not.toHaveProperty('personalMail')

    const cookie = await app.signIn('ana@example.com')
    const senders = await app.request('/api/auth/account/mail-senders', { cookie })
    expect(senders.status, await senders.clone().text()).toBe(200)

    const mail = app.auth.personalMailer(await app.userId('ana@example.com'))
    const notConfigured = new PersonalMailError('not_configured', 'gmail')
    await expect(mail.send({ to: 'bo@example.com', subject: 'Invoice', text: 'Attached.' })).rejects.toEqual(notConfigured)
    await expect(mail.senders()).rejects.toEqual(notConfigured)
    await expect(mail.sender()).rejects.toMatchObject({ status: 409, slug: 'personal-mail-not-configured', extras: { code: 'not_configured', provider: 'gmail' } })
  })
})
