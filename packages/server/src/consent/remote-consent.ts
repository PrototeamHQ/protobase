import type { ConsentProviderOptions } from './consent-settings'
import type { ConsentState } from './consent-store'
import { verifyConsentToken } from './consent-token'

// The app's side of a consent provider: it asks the provider server to server, as the token the platform gave it,
// for a person's choice, verifies the signed answer and keeps it with the session until it expires.

type Held = { state: ConsentState | undefined; expiresAt: number }

/**
 * A reader of people's choices from `provider`: one ask per session while its answer holds, by the session's id. A
 * provider that does not answer, or answers what does not verify, throws, so no recording starts on a guess.
 */
export const remoteConsent = (provider: ConsentProviderOptions, fetcher: typeof fetch = fetch, now = () => Date.now()) => {
  const held = new Map<string, Held>()
  const ask = async (email: string): Promise<Held> => {
    const response = await fetcher(`${provider.url}/token`, {
      method: 'POST',
      headers: { authorization: `Bearer ${provider.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    if (!response.ok) throw new Error(`The consent provider answered ${response.status}`)
    const { token } = (await response.json()) as { token?: string }
    if (typeof token !== 'string') throw new Error('The consent provider answered no token')
    return verifyConsentToken(provider.publicKey, token, email, new Date(now()))
  }
  return async (sessionId: string, email: string) => {
    const kept = held.get(sessionId)
    if (kept && kept.expiresAt > now()) return kept.state
    for (const [id, entry] of held) if (entry.expiresAt <= now()) held.delete(id)
    const answer = await ask(email)
    held.set(sessionId, answer)
    return answer.state
  }
}
