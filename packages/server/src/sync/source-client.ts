import type { SyncAsk, SyncQuery, SyncRequest, SyncSource } from '@protobase/schema'
import { parseExactJson } from '@protobase/schema/internal'
import { parseDuration } from '../files/duration'
import { isSecureUrl } from '../secure-url'
import { retryAfterMs } from '../webhooks/retry-schedule'
import { withQuery } from './query-string'
import { kindOf, SourceError } from './source-error'

/** An answer, and the source's own clock as it gave it, which is what its rows' times are read against. */
export type Answer = { body: unknown; at: Date }

const isRequest = (asked: SyncAsk): asked is { request: SyncRequest } => typeof asked.request === 'object' && asked.request !== null && 'method' in asked.request

const parsed = (text: string, what: string) => {
  if (text === '') return null
  try {
    return parseExactJson(text)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw new SourceError('failed', `${what}: the answer is not JSON`)
  }
}

// Every path is under it, so each request goes to this host and no other.
const baseOf = ({ name, url }: SyncSource) => {
  if (!URL.canParse(url) || !isSecureUrl(new URL(url))) throw new Error(`Sync source "${name}": its url must be https, as requests carry its credentials and records; plain http is only for this machine, such as http://localhost:3000`)
  return url.replace(/\/$/, '')
}

// A name counts in any case, so a source's `Content-Type` takes the place of ours instead of joining it.
const headersOf = (hasBody: boolean, ...given: ReadonlyArray<Record<string, string> | undefined>) => {
  const headers = new Headers({ accept: 'application/json', ...(hasBody && { 'content-type': 'application/json' }) })
  for (const [name, value] of given.flatMap((some) => Object.entries(some ?? {}))) headers.set(name, value)
  return headers
}

export const sourceClient = (source: SyncSource) => {
  const base = baseOf(source)
  const timeoutMs = parseDuration(source.timeout ?? '30 seconds', `Sync source "${source.name}" timeout`)

  const send = async ({ method, path, body, headers }: SyncRequest, query: SyncQuery, signal: AbortSignal): Promise<Answer> => {
    const what = `${method} ${path}`
    const answered = async () => {
      const own = await source.headers?.()
      const response = await fetch(withQuery(`${base}/${path.replace(/^\//, '')}`, query), {
        method,
        headers: headersOf(body !== undefined, own, headers),
        ...(body !== undefined && { body: JSON.stringify(body) }),
        // Refused rather than followed, as that would send the credentials elsewhere.
        redirect: 'manual',
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      })
      return { response, text: await response.text() }
    }
    const { response, text } = await answered().catch((error: unknown) => {
      if (signal.aborted) throw error
      throw new SourceError('failed', `${what}: ${error instanceof Error ? error.message : String(error)}`, { unreachable: true })
    })
    if (!response.ok) throw new SourceError(kindOf(response.status), `${what}: ${response.status} ${text.slice(0, 300)}`, { status: response.status, waitMs: retryAfterMs(response.headers.get('retry-after')) })
    const date = Date.parse(response.headers.get('date') ?? '')
    return { body: parsed(text, what), at: Number.isNaN(date) ? new Date() : new Date(date) }
  }

  /** Asks what a read asks, by the list at `path` unless it brings its own request. */
  const read = (path: string, asked: SyncAsk, signal: AbortSignal) => (isRequest(asked) ? send(asked.request, {}, signal) : send({ method: 'GET', path }, asked, signal))
  return { read }
}

export type SourceClient = ReturnType<typeof sourceClient>
