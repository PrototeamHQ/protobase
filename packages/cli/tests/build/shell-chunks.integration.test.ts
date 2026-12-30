import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readShell } from '../../src/build/installed-shell'
import { buildShell } from '../../src/build/shell'
import { pinnedNative } from '../../src/mobile/pinned-packages'

type Chunk = { file: string; imports: string[] }

// The shell's scripts, each with the scripts it imports statically.
const readChunks = async (assets: string) => {
  const chunks = new Map<string, Chunk>()
  for (const file of (await readdir(assets)).filter((name) => name.endsWith('.js'))) {
    const code = await readFile(path.join(assets, file), 'utf8')
    const imports = [...code.matchAll(/\b(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)].map((match) => match[1]!)
    chunks.set(file, { file, imports })
  }
  return chunks
}

// The scripts that load with `roots` and all they import statically.
const loadedWith = (roots: string[], chunks: Map<string, Chunk>) => {
  const loaded = new Set<string>()
  const visit = (file: string) => {
    if (loaded.has(file)) return
    loaded.add(file)
    for (const imported of chunks.get(file)?.imports ?? []) visit(imported)
  }
  for (const root of roots) visit(root)
  return loaded
}

const named = (file: string, name: string) => file.startsWith(`${name}-`)
const thirdParty = (file: string) => named(file, 'react') || named(file, 'vendor') || named(file, 'lib') || named(file, 'rolldown-runtime')

describe('the built shell', () => {
  let dir: string
  let chunks: Map<string, Chunk>
  // What index.html's script loads before the app draws, and what @protobase/ui's entry adds for an app with plugins
  let start: Set<string>

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-shell-chunks-'))
    await buildShell(dir)
    chunks = await readChunks(path.join(dir, 'assets'))
    const html = await readFile(path.join(dir, 'index.html'), 'utf8')
    start = loadedWith([...html.matchAll(/<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/g)].map((match) => match[1]!), chunks)
  }, 120_000)

  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('starts from a few chunks: react, vendor and the app’s own, which react and vendor do not import', () => {
    expect([...start].map((file) => file.split('-')[0]).sort()).toEqual(['app', 'index', 'react', 'rolldown', 'vendor'])
    for (const file of start) if (named(file, 'react') || named(file, 'vendor')) expect(chunks.get(file)!.imports.filter((imported) => !thirdParty(imported))).toEqual([])
  })

  it('loads the pages, the libraries only they use and the texts of each language as they are needed', () => {
    for (const lazy of ['list-page', 'record-page', 'composed-page', 'lib-recharts', 'lib-ajv', 'lib-jsonata', 'lib-zod', 'lib-pdfjs-dist', 'en', 'nl', 'workflows']) {
      expect([...chunks.keys()].some((file) => named(file, lazy)), lazy).toBe(true)
      expect([...start].filter((file) => named(file, lazy)), lazy).toEqual([])
    }
  })

  it('loads none of the charts’ library with a list, and none of the workflow engine’s with a record', () => {
    const list = loadedWith([[...chunks.keys()].find((file) => named(file, 'list-page'))!], chunks)
    const record = loadedWith([[...chunks.keys()].find((file) => named(file, 'record-page'))!], chunks)
    expect([...list].filter((file) => named(file, 'lib-recharts') || named(file, 'lib-ajv'))).toEqual([])
    expect([...record].filter((file) => named(file, 'workflows') || named(file, 'lib-ajv') || named(file, 'lib-jsonata'))).toEqual([])
  })

  it("opens PDF files and images with viewers of their own chunks, pdf.js's worker and decoders files of the build", async () => {
    for (const viewer of ['pdf-view', 'image-view', 'markdown-viewer']) {
      expect([...chunks.keys()].some((file) => named(file, viewer)), viewer).toBe(true)
      expect([...start].filter((file) => named(file, viewer)), viewer).toEqual([])
    }
    const assets = await readdir(path.join(dir, 'assets'))
    const worker = assets.find((file) => /^pdf\.worker\.min-[\w-]+\.mjs$/.test(file))
    expect(worker).toBeDefined()
    const codes = await Promise.all([...chunks.keys()].map((file) => readFile(path.join(dir, 'assets', file), 'utf8')))
    expect(codes.some((code) => code.includes(worker!))).toBe(true)
    expect(assets.some((file) => /^openjpeg-[\w-]+\.wasm$/.test(file))).toBe(true)
  })

  it('has no chunk of a library that imports a chunk of first-party code, so it changes only with its package', () => {
    const libraries = [...chunks.values()].filter((chunk) => named(chunk.file, 'lib'))
    expect(libraries.length).toBeGreaterThan(0)
    expect(libraries.filter((chunk) => !chunk.imports.every(thirdParty)).map((chunk) => chunk.file)).toEqual([])
  })

  it('names in protobase.shell.json the native packages it runs on in the mobile app', async () => {
    expect((await readShell(dir)).native).toEqual(pinnedNative)
  })

  it("is a production build of the app's own code, whose page loads its script and stylesheet by absolute URL", async () => {
    const index = await readFile(path.join(dir, 'index.html'), 'utf8')
    const assets = await readdir(path.join(dir, 'assets'))
    const script = assets.find((file) => /^index-[\w-]+\.js$/.test(file))
    const app = assets.find((file) => /^app-[\w-]+\.js$/.test(file))
    const style = assets.find((file) => /^app-[\w-]+\.css$/.test(file))
    expect(index).toContain(`src="/assets/${script}"`)
    expect(index).toContain(`href="/assets/${style}"`)
    expect(index).not.toContain('./main')
    expect(assets.filter((file) => file.endsWith('.map'))).toEqual([])
    const code = await readFile(path.join(dir, 'assets', app!), 'utf8')
    expect(code).not.toContain('@vite/client')
    expect(code).not.toContain('react-refresh')
    expect(code).not.toContain('jsxDEV')
  })

  it("links the project's theme after its own stylesheets, its favicon and touch icon, and registers its service worker, which caches the page and what it loads first", async () => {
    const index = await readFile(path.join(dir, 'index.html'), 'utf8')
    expect(index).toContain('<link rel="stylesheet" href="/protobase.theme.css">')
    expect(index.indexOf('href="/protobase.theme.css"')).toBeGreaterThan(index.lastIndexOf('/assets/app-'))
    expect(index).toContain('<link rel="icon" type="image/svg+xml" href="/protobase.favicon.svg">')
    expect(index).toContain('<link rel="apple-touch-icon" href="/protobase.apple-touch-icon.png">')
    expect(index).toContain(`'serviceWorker' in navigator && !window.Capacitor) navigator.serviceWorker.register('/protobase.sw.js')`)
    expect(index).toContain('<link rel="manifest" href="/api/manifest.webmanifest"')
    const assets = await readdir(path.join(dir, 'assets'))
    const script = assets.find((file) => /^index-[\w-]+\.js$/.test(file))
    const style = assets.find((file) => /^app-[\w-]+\.css$/.test(file))
    const worker = await readFile(path.join(dir, 'protobase.sw.js'), 'utf8')
    const precache = JSON.parse(/const precache = (.*)/.exec(worker)![1]!) as string[]
    expect(precache).toEqual(expect.arrayContaining(['/index.html', `/assets/${script}`, `/assets/${style}`, '/protobase.theme.css', '/protobase.favicon.svg']))
  })

})
