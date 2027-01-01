import { createHash, randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// The tests against a real changes service start the protobase-changes release pinned here, downloaded from its GitHub
// release and checked against the sha256 its SHA256SUMS lists, or `PROTOBASE_CHANGES_BINARY`, unchecked, such as a
// build of your own. A download that fails, or a machine the release has no build for, fails the test.
const release = {
  version: '0.1.15',
  sha256: {
    'protobase-changes-linux-amd64': 'd8b79fb50885a1bd3be3eeaf61c7f063d32db5528cd89f3fbb6dc4064be63937',
    'protobase-changes-linux-arm64': '2f3baba3e6c083eb3603bb11990d08a31b75d6e2a432c6a445d7229e8a11d26d',
    'protobase-changes-darwin-amd64': '8f578482a5a57e87daae4c1ecd7bb6f753acc472f712becdda03b9d05388da1c',
    'protobase-changes-darwin-arm64': '9f49f65fe0671398f3e4b39b4b3382ed73bf88b0e8dd51e7d332acf2bf46a525',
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
