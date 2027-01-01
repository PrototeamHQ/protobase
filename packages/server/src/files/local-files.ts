import { parseSize } from '@protobase/schema/internal'
import { HttpProblem } from '../problem'
import { parseDuration } from './duration'
import { limitedFileStore, type FileLimits } from './limits'
import { isWithin, realPath } from './real-path'
import type { FileProvider, FileStore, StoredObject } from './store'

// Loaded on first use, so the server still starts where there is no file system (Workers).
const node = async () => ({
  fs: await import('node:fs/promises'),
  streams: await import('node:fs'),
  path: await import('node:path'),
  stream: await import('node:stream'),
  pipeline: (await import('node:stream/promises')).pipeline,
  crypto: await import('node:crypto'),
})

const codeOf = (error: unknown) => (error instanceof Error ? (error as { code?: unknown }).code : undefined)

// A full disk, or a full quota: XFS project quotas answer ENOSPC, ext4 and user quotas EDQUOT.
const storageFull = () => new HttpProblem(507, 'storage-full', 'Insufficient Storage', 'There is no room left to store this file')

export type LocalFilesOptions = FileLimits & {
  /** The folder the files live in, created when missing; relative to the working directory. */
  dir: string
  /** Files anyone with the link may open, served without a signature. */
  public?: boolean
  /** Where public files are linked from instead of the app's own `/api/files/<provider>`, such as a CDN in front of it. */
  publicUrl?: string
  /**
   * How long bytes outlive their last reference; default `files.retention`, or 0 for a public provider.
   * @configInteger 0
   */
  retention?: number | string
}

/** A store in a folder on local disk. Writes go to `.tmp/` first and are renamed into place, so they are atomic. */
export const localFileStore = (dir: string): FileStore => {
  // Where a path leads: `entry`, its name in the real folder that holds it, which a rename or a delete acts on, and
  // `real`, the file behind it, which a read opens. Undefined when either is outside the folder, by the path's text or
  // through a symlink; the folder itself may be a symlink. What was checked is what is used: no caller takes the path as given.
  const inside = async (relative: string) => {
    const { path } = await node()
    const root = path.resolve(dir)
    const full = path.resolve(root, relative)
    if (full === root || !isWithin(full, root, path.sep)) return
    const realRoot = await realPath(root)
    const entry = path.join(await realPath(path.dirname(full)), path.basename(full))
    const real = await realPath(entry)
    return [path.dirname(entry), real].every((target) => isWithin(target, realRoot, path.sep)) ? { entry, real } : undefined
  }

  const resolve = async (relative: string) => {
    const place = await inside(relative)
    if (place === undefined) throw new Error(`"${relative}" is outside the file store`)
    return place
  }

  // Undefined for what is no file, or is gone.
  const find = async (relative: string, place: () => Promise<{ real: string }>) => {
    const { fs } = await node()
    try {
      const { real } = await place()
      const stat = await fs.stat(real)
      return stat.isFile() ? { real, object: { path: relative, size: stat.size, modified: stat.mtime } satisfies StoredObject } : undefined
    } catch (error) {
      if (codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR') return undefined
      throw error
    }
  }

  const head = async (relative: string): Promise<StoredObject | undefined> => (await find(relative, () => resolve(relative)))?.object

  const put = async (relative: string, body: ReadableStream<Uint8Array>) => {
    const { fs, streams, path, stream, pipeline, crypto } = await node()
    const { entry } = await resolve(relative)
    const temporary = (await resolve(`.tmp/${crypto.randomUUID()}`)).entry
    await fs.mkdir(path.dirname(temporary), { recursive: true })
    await fs.mkdir(path.dirname(entry), { recursive: true })
    try {
      // Writable.toWeb() would buffer the whole body on Node; a pipeline streams it.
      await pipeline(stream.Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>), streams.createWriteStream(temporary, { flags: 'wx' }))
      await fs.rename(temporary, entry)
    } catch (error) {
      await fs.rm(temporary, { force: true })
      if (codeOf(error) === 'ENOSPC' || codeOf(error) === 'EDQUOT') throw storageFull()
      throw error
    }
    return { size: (await fs.stat(entry)).size }
  }

  const read = async (relative: string, range?: { start: number; end: number }) => {
    const { streams, stream } = await node()
    const found = await find(relative, () => resolve(relative))
    if (!found) return undefined
    const reader = streams.createReadStream(found.real, range ? { start: range.start, end: range.end } : {})
    return stream.Readable.toWeb(reader) as unknown as ReadableStream<Uint8Array>
  }

  const remove = async (relative: string) => {
    const { fs } = await node()
    await fs.rm((await resolve(relative)).entry, { force: true })
  }

  const list = async (prefix: string) => {
    const { fs, path } = await node()
    const folder = prefix.replace(/\/$/, '')
    const root = path.resolve(dir)
    const under = path.relative(root, path.resolve(root, folder))
    const real = prefix === '' ? await realPath(root) : (await resolve(folder)).real
    // The names under a folder; a symlink is one name, never walked into, as it may lead to a folder of any size.
    const namesIn = async (inner: string): Promise<string[]> => {
      const entries = await fs.readdir(path.join(real, inner), { withFileTypes: true }).catch((error: unknown) => {
        if (codeOf(error) === 'ENOENT') return []
        throw error
      })
      const names: string[] = []
      for (const entry of entries) {
        const name = path.join(inner, entry.name)
        if (!entry.isDirectory()) names.push(name)
        else for (const deeper of await namesIn(name)) names.push(deeper)
      }
      return names
    }
    const found: StoredObject[] = []
    for (const name of await namesIn('')) {
      const relative = path.join(under, name).split(path.sep).join('/')
      // A symlink out of the folder is no file of the store, nor is one that leads nowhere: in a circle, through a file or
      // through a folder the server may not open.
      const place = await inside(relative).catch((error: unknown) => {
        if (['ELOOP', 'ENOTDIR', 'EACCES'].includes(codeOf(error) as string)) return
        throw error
      })
      const file = place && (await find(relative, async () => place))
      if (file) found.push(file.object)
    }
    return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  }

  return { put, head, read, delete: remove, list }
}

/** A provider on local disk: `localFiles({ dir: './data/files/private' })`. */
export const localFiles = ({ dir, public: isPublic = false, publicUrl, retention, maxBytes, maxFiles }: LocalFilesOptions): FileProvider => ({
  store: limitedFileStore(localFileStore(dir), { maxBytes, maxFiles }),
  public: isPublic || publicUrl !== undefined,
  localDir: dir,
  ...(publicUrl !== undefined && { publicUrl: publicUrl.replace(/\/$/, '') }),
  ...(retention !== undefined && { retention: parseDuration(retention, 'retention') }),
  ...(maxBytes !== undefined && { maxBytes: parseSize(maxBytes) }),
})
