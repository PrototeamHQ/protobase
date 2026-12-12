import { createHash, randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// The tests against a real changes service start the protobase-changes release pinned here, downloaded from its GitHub
// release and checked against the sha256 its SHA256SUMS lists, or `PROTOBASE_CHANGES_BINARY`, unchecked, such as a
// build of your own. A download that fails, or a machine the release has no build for, fails the test.
const release = {
  version: '0.1.9',
  sha256: {
    'protobase-changes-linux-amd64': '7c3c7f30d913760aac4099d9492f3bc7711758b57da244dadf4cebeb613e40f4',
    'protobase-changes-linux-arm64': '380006d9b6e81832cfefa7ef823f73f4febeb3c003a7ecc095e28fdf4de045e4',
    'protobase-changes-darwin-amd64': 'e41736f480bb717dab45040b4052f17fdae565e6b2724206aef2196813557b07',
    'protobase-changes-darwin-arm64': '640afa4e4478242a14dddfd4b0059c52bc6b45e6faa3f49e4b83d2f28383393e',
  } as Record<string, string>,
}

const goos: Record<string, string> = { linux: 'linux', darwin: 'darwin' }
const goarch: Record<string, string> = { x64: 'amd64', arm64: 'arm64' }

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

/** The path of the protobase-changes binary: the pinned release's for this machine, cached in the temporary folder. */
export const changesBinary = async () => {
  const own = process.env.PROTOBASE_CHANGES_BINARY
  if (own) return path.resolve(own)
  const asset = `protobase-changes-${goos[process.platform]}-${goarch[process.arch]}`
  const expected = release.sha256[asset]
  if (!expected) throw new Error(`protobase-changes ${release.version} has no build for ${process.platform}-${process.arch}: set PROTOBASE_CHANGES_BINARY to a binary of your own`)

  const dir = path.join(tmpdir(), 'protobase-changes', release.version)
  const file = path.join(dir, asset)
  const cached = await readCached(file)
  if (cached && sha256(cached) === expected) return file

  const url = `https://github.com/PrototeamHQ/protobase-changes/releases/download/v${release.version}/${asset}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}: set PROTOBASE_CHANGES_BINARY to a binary of your own`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (sha256(bytes) !== expected) throw new Error(`protobase-changes from ${url} is not the pinned build`)
  // Written to a file of its own and renamed into place, so files running side by side never start a partial binary.
  await mkdir(dir, { recursive: true })
  const partial = `${file}.${randomBytes(6).toString('hex')}.partial`
  await writeFile(partial, bytes)
  await chmod(partial, 0o755)
  await rename(partial, file)
  return file
}
