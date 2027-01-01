import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { createInterface } from 'node:readline'

type Packed = { name: string; version: string; tarball: string }

const readPacked = (archives: string): Packed[] => JSON.parse(readFileSync(path.join(archives, 'packages.json'), 'utf8'))

const packument = (archives: string, { name, tarball }: Packed, origin: string) => {
  const file = path.join(archives, tarball)
  const manifest = JSON.parse(execFileSync('tar', ['-xzf', file, '-O', 'package/package.json'], { encoding: 'utf8' }))
  const integrity = `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`
  return {
    name,
    'dist-tags': { latest: manifest.version },
    versions: { [manifest.version]: { ...manifest, dist: { tarball: `${origin}/tarballs/${tarball}`, integrity } } },
  }
}

const serve = (archives: string) => {
  const packed = readPacked(archives)
  const server = createServer((request, response) => {
    const origin = `http://${request.headers.host}`
    const requested = decodeURIComponent(new URL(request.url!, origin).pathname)
    const archive = packed.find(({ tarball }) => requested === `/tarballs/${tarball}`)
    if (archive) {
      response.end(readFileSync(path.join(archives, archive.tarball)))
      return
    }
    const named = packed.find(({ name }) => requested === `/${name}`)
    if (!named) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(packument(archives, named, origin)))
  })
  server.listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`))
}

/**
 * Serves the tarballs of `scripts/publish.mjs --pack --out` as an npm registry, in a process of its own: the tests run
 * `bun install` with spawnSync, which would block a server in theirs.
 */
export const startPackedRegistry = async (dir: string) => {
  const archives = path.resolve(dir)
  const child = spawn('bun', [import.meta.filename, archives], { stdio: ['ignore', 'pipe', 'inherit'] })
  const url = await new Promise<string>((resolve, reject) => {
    createInterface({ input: child.stdout }).once('line', resolve)
    child.once('error', reject)
    child.once('exit', (code) => reject(new Error(`The packed registry exited with ${code} before it listened`)))
  })
  return { version: readPacked(archives)[0]!.version, url, close: () => child.kill() }
}

if (import.meta.main) serve(process.argv[2]!)
