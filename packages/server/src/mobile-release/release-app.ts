import { Hono } from 'hono'
import { getMimeType } from 'hono/utils/mime'
import { mobileReleaseBasePath, releaseStatementFile } from '@protobase/schema/internal'
import { notFound, problemResponse } from '../problem'
import type { MobileRelease } from './release'

export type MobileReleaseAppInput = {
  /** `undefined` when the server serves no release, such as the API alone, whose app files a host serves. */
  release?: MobileRelease
}

// The statement changes with each release, so a cache keeps it briefly; the updater asks with `?t=` besides. A file's
// URL names its content, by its hashed name or the `?h=` the updater adds, so it is kept for good.
const statementCache = 'public, max-age=60'
const fileCache = 'public, max-age=31536000, immutable'

// The href a path names, each segment decoded once; `undefined` for a malformed escape.
const pathOf = (path: string) => {
  try {
    return path.split('/').map(decodeURIComponent).join('/')
  } catch {
    return undefined
  }
}

/**
 * The live updater's routes under `mobileReleaseBasePath`: `release.json`, the release's statement, which names the
 * current release and lists its files, and each file at its own path (`releaseFilePath`). A query is ignored: it is
 * only for caches. Public, as the app's page reads the statement on its own origin.
 */
export const mobileReleaseApp = ({ release }: MobileReleaseAppInput) =>
  new Hono().get(`${mobileReleaseBasePath}/*`, (c) => {
    const href = pathOf(new URL(c.req.url).pathname.slice(mobileReleaseBasePath.length + 1))
    const content = !release || href === undefined ? undefined : href === releaseStatementFile ? release.statement : release.files.get(href)
    if (!content) return problemResponse(notFound('The release has no such file, or there is no release'), c.req.path)
    return c.body(content as Uint8Array<ArrayBuffer>, 200, {
      'content-type': getMimeType(href as string) ?? 'application/octet-stream',
      'cache-control': href === releaseStatementFile ? statementCache : fileCache,
      'access-control-allow-origin': '*',
    })
  })
