import { createHash, randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { realtimeAsset, realtimeDownloadBase, realtimeRelease, type RealtimeRelease } from './realtime-release'
import { userCacheDir } from './user-cache-dir'

export const realtimeBinaryVariable = 'PROTOBASE_REALTIME_BINARY'
export const realtimeDownloadVariable = 'PROTOBASE_REALTIME_DOWNLOAD_URL'

export type RealtimeBinaryOptions = {
  env?: NodeJS.ProcessEnv
  release?: RealtimeRelease
  /** The folder the versions are cached in, `<user cache dir>/protobase/realtime` by default. */
  cacheDir?: string
  platform?: string
  arch?: string
  fetch?: typeof fetch
  /** The waits before each new download attempt after one fails, in milliseconds: one attempt more than there are waits. */
  retryDelays?: number[]
}

const defaultRetryDelays = [500, 1000]

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

// The cached file's bytes; undefined when there is none.
const readCached = async (file: string) => {
  try {
    return await readFile(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
}

// One attempt at the asset's bytes: the bytes, or why the attempt failed.
type Attempt = { bytes: Uint8Array; failure?: undefined } | { bytes?: undefined; failure: string }

const attempt = async (url: string, fetchAsset: typeof fetch): Promise<Attempt> => {
  let response: Response
  try {
    response = await fetchAsset(url)
  } catch (error) {
    // fetch rejects with a TypeError when the request cannot be made at all, such as without a network.
    if (error instanceof TypeError) return { failure: 'no connection' }
    throw error
  }
  if (!response.ok) return { failure: `HTTP ${response.status}` }
  return { bytes: new Uint8Array(await response.arrayBuffer()) }
}

// The asset's bytes from `url`, tried again after each of `retryDelays`, failing with the last attempt's reason and the
// way around a download that cannot be made.
const download = async (url: string, fetchAsset: typeof fetch, retryDelays: number[]) => {
  let result = await attempt(url, fetchAsset)
  for (const delay of retryDelays) {
    if (result.bytes) return result.bytes
    await sleep(delay)
    result = await attempt(url, fetchAsset)
  }
  if (result.bytes) return result.bytes
  throw new Error(`protobase dev could not download Protobase Realtime from ${url} (${result.failure}): check the connection, or set ${realtimeBinaryVariable} to a binary of your own`)
}

/**
 * The path of the Protobase Realtime binary protobase dev runs: `PROTOBASE_REALTIME_BINARY` when it is set, unchecked;
 * otherwise the pinned release's asset for this machine from the cache, its sha256 checked on every call, downloaded
 * from the release's tag on first use or when the cached file no longer matches, tried up to three times in all. A download is written to a file of
 * its own, checked, made executable and only then renamed into place, so runs side by side or one cut off never leave
 * a partial binary in the cache.
 */
export const realtimeBinary = async ({ env = process.env, release = realtimeRelease, cacheDir, platform = process.platform, arch = process.arch, fetch: fetchAsset = fetch, retryDelays = defaultRetryDelays }: RealtimeBinaryOptions = {}) => {
  const own = env[realtimeBinaryVariable]
  if (own) return path.resolve(own)

  const asset = realtimeAsset(platform, arch)
  const expected = asset && release.sha256[asset]
  if (!asset || !expected) throw new Error(`Protobase Realtime ${release.version} has no build for ${platform}-${arch}: set ${realtimeBinaryVariable} to a binary of your own, or set realtime.relay.url to a running relay`)

  const versionDir = path.join(cacheDir ?? path.join(userCacheDir(env, platform), 'protobase', 'realtime'), release.version)
  const file = path.join(versionDir, asset)
  const cached = await readCached(file)
  if (cached && sha256(cached) === expected) return file
  if (cached) await rm(file, { force: true })

  const url = `${env[realtimeDownloadVariable] || realtimeDownloadBase}/v${release.version}/${asset}`
  const bytes = await download(url, fetchAsset, retryDelays)
  const actual = sha256(bytes)
  if (actual !== expected) throw new Error(`Protobase Realtime from ${url} has sha256 ${actual}, not the pinned ${expected}, so protobase dev does not run it`)

  await mkdir(versionDir, { recursive: true })
  const partial = `${file}.${randomBytes(6).toString('hex')}.partial`
  try {
    await writeFile(partial, bytes)
    await chmod(partial, 0o755)
    await rename(partial, file)
  } finally {
    // Gone after the rename; after a failure, removed so the cache keeps no partial file. A removal that fails too is
    // left alone, so the error thrown is the one that stopped the install.
    await rm(partial, { force: true }).catch(() => undefined)
  }
  return file
}
