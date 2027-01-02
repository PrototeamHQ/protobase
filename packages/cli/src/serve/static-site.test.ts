import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { servedShell } from './served-shell'
import { frameHeaders, serveStaticSite, type StaticSite } from './static-site'

const page = (pathname: string, init: RequestInit = {}) => new Request(`http://local${pathname}`, init)
const navigation = (pathname: string) => page(pathname, { headers: { accept: 'text/html,application/xhtml+xml' } })

describe('serveStaticSite', () => {
  let site: StaticSite
  beforeAll(async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'protobase-site-'))
    await writeFile(path.join(root, 'secret.txt'), 'outside')
    const publicDir = path.join(root, 'public')
    await mkdir(path.join(publicDir, 'assets'), { recursive: true })
    await writeFile(path.join(publicDir, 'index.html'), '<!doctype html><title>app</title>')
    await writeFile(path.join(publicDir, 'assets/index-abc123.js'), 'console.log(1)')
    // A page of the app's own beside the shell
    await writeFile(path.join(publicDir, 'own.html'), '<script>document.title = "mine"</script>')
    site = { publicDir, spa: 'index.html' }
  })
  afterAll(() => rm(path.dirname(site.publicDir), { recursive: true, force: true }))

  it("serves a hashed asset as immutable, and the app's page to be stored nowhere, at every address of the app", async () => {
    const asset = await serveStaticSite(site, page('/assets/index-abc123.js'))
    expect(asset.status).toBe(200)
    expect(asset.headers.get('content-type')).toContain('javascript')
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(await asset.text()).toBe('console.log(1)')

    const index = await serveStaticSite(site, page('/'))
    expect(index.headers.get('content-type')).toContain('text/html')
    expect(await index.text()).toContain('<title>app</title>')
    for (const request of [page('/'), page('/index.html'), navigation('/orders/42'), navigation('/-/sign-in')]) expect((await serveStaticSite(site, request)).headers.get('cache-control')).toBe('no-store')
  })

  it('answers a navigation to a path that is no file, or cannot be decoded, with the SPA page', async () => {
    for (const pathname of ['/100%', '/%E0%A4%A']) {
      const undecoded = await serveStaticSite(site, navigation(pathname))
      expect(undecoded.status).toBe(200)
      expect(await undecoded.text()).toContain('<title>app</title>')
    }
    const deep = await serveStaticSite(site, navigation('/orders/42'))
    expect(deep.status).toBe(200)
    expect(await deep.text()).toContain('<title>app</title>')
  })

  it('keeps every file and page out of other sites\' frames', async () => {
    for (const request of [page('/assets/index-abc123.js'), page('/'), navigation('/-/connect')]) {
      const response = await serveStaticSite(site, request)
      expect(response.headers.get('x-frame-options')).toBe('DENY')
      expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'none'; frame-src 'none'")
    }
    expect(frameHeaders).toEqual({ 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'; frame-src 'none'" })
  })

  it('answers /favicon.ico with the app\'s favicon, or its PNG icon when it has one', async () => {
    const own = { ...site, publicDir: await mkdtemp(path.join(tmpdir(), 'protobase-icons-')) }
    await writeFile(path.join(own.publicDir, 'protobase.favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const svg = await serveStaticSite(own, page('/favicon.ico'))
    expect(svg.headers.get('content-type')).toContain('image/svg+xml')
    expect(await svg.text()).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>')

    await writeFile(path.join(own.publicDir, 'protobase.icon-512.png'), 'png')
    const png = await serveStaticSite(own, page('/favicon.ico'))
    expect(png.status).toBe(200)
    expect(png.headers.get('content-type')).toBe('image/png')
    await rm(own.publicDir, { recursive: true, force: true })
  })

  it('answers 404 for a missing file that is not a navigation', async () => {
    expect((await serveStaticSite(site, page('/assets/gone.js'))).status).toBe(404)
  })

  it('never serves a file outside the public folder', async () => {
    for (const pathname of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/%E0%A4%A']) {
      const response = await serveStaticSite(site, page(pathname))
      expect(response.status).toBe(404)
    }
  })

  it("serves a frame's page as immutable, and as a page that runs nothing when opened by itself", async () => {
    await mkdir(path.join(site.publicDir, 'frames'), { recursive: true })
    await writeFile(path.join(site.publicDir, 'frames/SpendMap.0123456789ab.html'), '<!doctype html><script type="module">document.body.append(1)</script>')
    const response = await serveStaticSite(site, page('/frames/SpendMap.0123456789ab.html'))
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(response.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'; frame-ancestors 'none'")
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin')
  })

  it("with a shell of its own, answers the shell's paths, the root and navigations from it, and the rest from the bundle", async () => {
    const dir = path.join(path.dirname(site.publicDir), 'shell')
    await mkdir(path.join(dir, 'assets'), { recursive: true })
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>own app</title>')
    await writeFile(path.join(dir, 'assets/index-fff999.js'), 'console.log(2)')
    await writeFile(path.join(site.publicDir, 'release.json'), '{"manifest":[]}')
    await writeFile(path.join(site.publicDir, 'release.json.sig'), 'abcd')
    const withShell = { ...site, shell: { dir, paths: ['/index.html', '/assets'] } }

    for (const request of [page('/'), page('/index.html'), navigation('/orders/42')]) expect(await (await serveStaticSite(withShell, request)).text()).toContain('own app')
    expect(await (await serveStaticSite(withShell, page('/assets/index-fff999.js'))).text()).toBe('console.log(2)')
    expect((await serveStaticSite(withShell, page('/assets/index-fff999.js'))).headers.get('cache-control')).toContain('immutable')
    // The bundle's copy is not served beside the shell's.
    expect((await serveStaticSite(withShell, page('/assets/index-abc123.js'))).status).toBe(404)
    // Nor is the release the bundle was built with, which names that copy
    for (const request of [page('/release.json'), navigation('/release.json'), page('/release.json.sig'), navigation('/release.json.sig')]) expect((await serveStaticSite(withShell, request)).status).toBe(404)
    for (const request of [page('/'), navigation('/-/connect')]) {
      expect((await serveStaticSite(withShell, request)).headers.get('cache-control')).toBe('no-store')
      expect((await serveStaticSite(withShell, request)).headers.get('content-security-policy')).toBe("frame-ancestors 'none'; frame-src 'none'")
    }
    // The bundle's other files are served beside the shell
    expect(await (await serveStaticSite(withShell, page('/own.html'))).text()).toContain('mine')
  })

  it("with a shell of its own, takes nothing the bundle's manifest says for the shell's", async () => {
    const dir = path.join(path.dirname(site.publicDir), 'shell')
    // A manifest the app's build rewrote: its own page as the SPA page
    const rewritten = { ...site, spa: 'own.html', shell: { dir, paths: ['/index.html', '/assets'] } }
    // A navigation gets the shell's own page, not the one the manifest names
    expect(await (await serveStaticSite(rewritten, navigation('/unknown/route'))).text()).toContain('own app')
    // A path that leaves the shell's folder once decoded is read where it lands: in the bundle, or the shell's own page
    expect(await (await serveStaticSite(rewritten, page('/assets/..%2Fown.html'))).text()).toContain('mine')
    expect(await (await serveStaticSite(rewritten, page('/frames/..%2Findex.html'))).text()).toContain('own app')
  })

  it("answers the release its own shell carries, and every file it names, byte for byte", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-released-shell-'))
    const files = { 'index.html': '<!doctype html><html><head></head></html>', 'assets/app-1.js': 'app', 'protobase.shell.json': JSON.stringify({ protobase: '0.13.0', paths: ['/index.html', '/assets'], builtAt: 1_700_000_000_000, native: {} }) }
    await mkdir(path.join(dir, 'assets'))
    for (const [href, text] of Object.entries(files)) await writeFile(path.join(dir, href), text)
    const statement = JSON.stringify({ manifest: Object.keys(files).map((href) => ({ href, checksum: '', sizeInBytes: 0 })) }, null, 2) + '\n'
    await writeFile(path.join(dir, 'release.json'), statement)
    await writeFile(path.join(dir, 'release.json.sig'), '00')
    const { shell } = await servedShell(dir)
    const released = { ...site, shell: shell! }
    for (const [href, text] of Object.entries({ ...files, 'release.json': statement, 'release.json.sig': '00' })) expect({ href, text: await (await serveStaticSite(released, page(`/${href}`))).text() }).toEqual({ href, text })
    for (const method of ['GET', 'HEAD']) {
      const response = await serveStaticSite(released, page('/release.json', { method }))
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-cache')
      expect(response.headers.get('Protobase-Release-Signature')).toBe('00')
    }
    expect((await serveStaticSite(released, page('/index.html'))).headers.get('Protobase-Release-Signature')).toBeNull()
    // What the updater downloads is the file, whatever it says it accepts
    expect(await (await serveStaticSite(released, navigation('/index.html'))).text()).toBe(files['index.html'])
    for (const request of [page('/'), navigation('/orders/42')]) expect(await (await serveStaticSite(released, request)).text()).toBe(files['index.html'])
    // The bundle's own files beside the shell are still served
    expect(await (await serveStaticSite(released, page('/own.html'))).text()).toContain('mine')
    await rm(dir, { recursive: true, force: true })
  })

  it('serves ordinary release.json without a signature and refuses a malformed sidecar', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-unsigned-release-'))
    try {
      const content = '{"version":"1.0.0"}'
      await writeFile(path.join(dir, 'release.json'), content)
      const unsigned = { publicDir: dir, spa: 'index.html' }
      const ordinary = await serveStaticSite(unsigned, page('/release.json'))
      expect(ordinary.status).toBe(200)
      expect(ordinary.headers.get('Protobase-Release-Signature')).toBeNull()
      expect(await ordinary.text()).toBe(content)

      await writeFile(path.join(dir, 'release.json.sig'), '00\n')
      const malformed = await serveStaticSite(unsigned, page('/release.json'))
      expect(malformed.status).toBe(500)
      expect(await malformed.text()).toBe('Malformed release.json.sig')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('refuses methods other than GET and HEAD', async () => {
    const response = await serveStaticSite(site, page('/', { method: 'POST' }))
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
  })
})
