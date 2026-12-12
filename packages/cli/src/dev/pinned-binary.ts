import { createHash, randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pinnedAsset, type PinnedRelease, type PinnedTool } from './pinned-tool'
import { userCacheDir } from './user-cache-dir'

export type PinnedBinaryOptions = {
  env?: NodeJS.ProcessEnv
  /** The release in place of the tool's pinned one. */
  release?: PinnedRelease
  /** The folder the versions are cached in, `<user cache dir>/protobase/<tool's cache>` by default. */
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
  try {
    const response = await fetchAsset(url)
    if (!response.ok) return { failure: `HTTP ${response.status}` }
    return { bytes: new Uint8Array(await response.arrayBuffer()) }
  } catch (error) {
    // fetch rejects with a TypeError when the request cannot be made at all, such as without a network, and reading
    // the body does when the connection breaks off: either is an attempt that failed.
    if (error instanceof TypeError) return { failure: 'no connection' }
    throw error
  }
}

// The asset's bytes from `url`, tried again after each of `retryDelays`, failing with the last attempt's reason and the
// way around a download that cannot be made.
const download = async (tool: PinnedTool, url: string, fetchAsset: typeof fetch, retryDelays: number[]) => {
  let result = await attempt(url, fetchAsset)
  for (const delay of retryDelays) {
    if (result.bytes) return result.bytes
    await sleep(delay)
    result = await attempt(url, fetchAsset)
  }
  if (result.bytes) return result.bytes
  throw new Error(`protobase dev could not download ${tool.name} from ${url} (${result.failure}): check the connection, or set ${tool.binaryVariable} to a binary of your own`)
}

/**
 * The path of the binary of `tool` protobase dev runs: its `binaryVariable` when it is set, unchecked;
 * otherwise the pinned release's asset for this machine from the cache, its sha256 checked on every call, downloaded
 * from the release's tag on first use or when the cached file no longer matches, tried up to three times in all. A download is written to a file of
 * its own, checked, made executable and only then renamed into place, so runs side by side or one cut off never leave
 * a partial binary in the cache.
 */
export const pinnedBinary = async (tool: PinnedTool, { env = process.env, release = tool.release, cacheDir, platform = process.platform, arch = process.arch, fetch: fetchAsset = fetch, retryDelays = defaultRetryDelays }: PinnedBinaryOptions = {}) => {
  const own = env[tool.binaryVariable]
  if (own) return path.resolve(own)

  const asset = pinnedAsset(tool.asset, platform, arch)
  const expected = asset && release.sha256[asset]
  if (!asset || !expected) throw new Error(`${tool.name} ${release.version} has no build for ${platform}-${arch}: set ${tool.binaryVariable} to a binary of your own, ${tool.otherwise}`)

  const versionDir = path.join(cacheDir ?? path.join(userCacheDir(env, platform), 'protobase', tool.cache), release.version)
  const file = path.join(versionDir, asset)
  const cached = await readCached(file)
  if (cached && sha256(cached) === expected) return file
  if (cached) await rm(file, { force: true })

  const url = `${env[tool.downloadVariable] || tool.downloadBase}/v${release.version}/${asset}`
  const bytes = await download(tool, url, fetchAsset, retryDelays)
  const actual = sha256(bytes)
  if (actual !== expected) throw new Error(`${tool.name} from ${url} has sha256 ${actual}, not the pinned ${expected}, so protobase dev does not run it`)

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
