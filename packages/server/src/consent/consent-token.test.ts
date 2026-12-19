import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose'
import { describe, expect, it } from 'vitest'
import { signConsentToken, verifyConsentToken } from './consent-token'
import { remoteConsent } from './remote-consent'

const keys = async () => {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true })
  return { signing: await exportPKCS8(privateKey), public: await exportSPKI(publicKey) }
}

const state = { id: '41', analytics: true, recordedAt: '2026-12-19T10:00:00.000Z' }
const now = new Date('2026-12-19T12:00:00Z')

describe("a consent provider's token", () => {
  it("holds the person's latest choice, for them alone, until it expires", async () => {
    const { signing, public: publicKey } = await keys()
    const token = await signConsentToken(signing, 'Ann@example.com', state, now)
    expect(await verifyConsentToken(publicKey, token, 'ann@example.com', now)).toEqual({ state, expiresAt: now.getTime() + 600_000 })
    await expect(verifyConsentToken(publicKey, token, 'bob@example.com', now)).rejects.toThrow()
    await expect(verifyConsentToken(publicKey, token, 'ann@example.com', new Date(now.getTime() + 601_000))).rejects.toThrow()
  })

  it('says none for a person without a choice, and refuses a token signed with another key', async () => {
    const [ours, theirs] = [await keys(), await keys()]
    expect((await verifyConsentToken(ours.public, await signConsentToken(ours.signing, 'ann@example.com', undefined, now), 'ann@example.com', now)).state).toBeUndefined()
    await expect(verifyConsentToken(ours.public, await signConsentToken(theirs.signing, 'ann@example.com', state, now), 'ann@example.com', now)).rejects.toThrow()
  })
})

describe('the app of a consent provider', () => {
  it('asks it once per session while its answer holds, with its token, and again once it expired', async () => {
    const { signing, public: publicKey } = await keys()
    const asked: Array<{ url: string; authorization: string | null; body: unknown }> = []
    const fetcher = (async (url: string, init: RequestInit) => {
      asked.push({ url, authorization: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) })
      return Response.json({ token: await signConsentToken(signing, 'ann@example.com', state, new Date(clock)) })
    }) as unknown as typeof fetch
    let clock = now.getTime()
    const read = remoteConsent({ url: 'https://central.example.com/api/consent', publicKey, token: 'pat_1' }, fetcher, () => clock)
    expect(await read('session-1', 'ann@example.com')).toEqual(state)
    expect(await read('session-1', 'ann@example.com')).toEqual(state)
    expect(asked).toEqual([{ url: 'https://central.example.com/api/consent/token', authorization: 'Bearer pat_1', body: { email: 'ann@example.com' } }])
    clock += 601_000
    await read('session-1', 'ann@example.com')
    expect(asked).toHaveLength(2)
  })

  it('throws for a provider that refuses, so nothing records on a guess', async () => {
    const read = remoteConsent({ url: 'https://central.example.com/api/consent', publicKey: 'PEM', token: 'pat_1' }, (async () => new Response(null, { status: 403 })) as unknown as typeof fetch)
    await expect(read('session-1', 'ann@example.com')).rejects.toThrow('The consent provider answered 403')
  })
})
