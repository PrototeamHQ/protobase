import { mobileReleaseBasePath, releaseStatementFile } from '@protobase/schema/internal'

/** How long the app waits for the server's answer before it goes on with the files it runs. */
export const releaseCheckTimeoutMs = 15_000

// The largest statement the app reads, as the guard does.
const maxStatementBytes = 1024 * 1024

export type ReleaseCheckInput = { apiOrigin: string; now: () => number }

// What fetch throws when it gets no answer: no network (TypeError), or the timeout (TimeoutError).
const noAnswer = (error: unknown) => error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')

/**
 * The id of a release whose statement is `statement`, as the guard and the server name it: the first 16 hex digits
 * of the bytes' sha256.
 */
export const releaseIdOf = async (statement: ArrayBuffer) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', statement))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16)

/**
 * The id of the release the app's server serves now, from its statement, `<api origin>/api/mobile/release.json`,
 * asked with `?t=<now>` so that no cache answers with an older one. `undefined` for anything but a 200 holding a
 * statement no larger than the guard reads: a 404 without a release, a 503 while the server starts, no network or
 * the timeout, after which the app keeps the files it runs. The statement is not checked here, only by the guard when
 * it downloads the release. The route is public, so no credentials go with it.
 */
export const checkRelease = async (fetch: typeof globalThis.fetch, { apiOrigin, now }: ReleaseCheckInput): Promise<string | undefined> => {
  const url = `${apiOrigin}${mobileReleaseBasePath}/${releaseStatementFile}?t=${now()}`
  try {
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(releaseCheckTimeoutMs) })
    if (response.status !== 200) return
    const statement = await response.arrayBuffer()
    if (statement.byteLength === 0 || statement.byteLength > maxStatementBytes) return
    return await releaseIdOf(statement)
  } catch (error) {
    if (noAnswer(error)) return
    throw error
  }
}
