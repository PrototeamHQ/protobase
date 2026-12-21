import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { servedShell } from './served-shell'
import { frameHeaders, sandboxHeaders, serveStaticSite, type StaticSite } from './static-site'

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
    // What a project's build could leave beside the shell, which must run nothing
    await writeFile(path.join(publicDir, 'own.html'), '<script>document.title = "mine"</script>')
    await writeFile(path.join(publicDir, 'data.xml'), '<x/>')
    site = { publicDir, spa: 'index.html', copied: ['/index.html', '/assets'] }
  })
  afterAll(() => rm(path.dirname(site.publicDir), { recursive: true, force: true }))

  it('serves a hashed asset as immutable and index.html as revalidated', async () => {
    const asset = await serveStaticSite(site, page('/assets/index-abc123.js'))
    expect(asset.status).toBe(200)
    expect(asset.headers.get('content-type')).toContain('javascript')
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(await asset.text()).toBe('console.log(1)')

    const index = await serveStaticSite(site, page('/'))
    expect(index.headers.get('content-type')).toContain('text/html')
    expect(index.headers.get('cache-control')).toBe('no-cache')
    expect(await index.text()).toContain('<title>app</title>')
  })

  it('answers a navigation to a path that is no file with the SPA page', async () => {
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

  it("runs script from the shell's own files alone: any other file of the bundle is sandboxed", async () => {
    for (const at of ['/own.html', '/data.xml']) expect((await serveStaticSite(site, page(at))).headers.get('content-security-policy')).toBe(sandboxHeaders['content-security-policy'])
    for (const request of [page('/'), page('/index.html'), page('/assets/index-abc123.js'), navigation('/orders/42')]) expect((await serveStaticSite(site, request)).headers.get('content-security-policy')).toBe(frameHeaders['content-security-policy'])
  })

  it('answers /favicon.ico with the app\'s favicon, or its PNG icon when it has one', async () => {
    const own = { ...site, publicDir: await mkdtemp(path.join(tmpdir(), 'protobase-icons-')) }
    await writeFile(path.join(own.publicDir, 'protobase.favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const svg = await serveStaticSite(own, page('/favicon.ico'))
    expect(svg.headers.get('content-type')).toContain('image/svg+xml')
    expect(await svg.text()).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>')
    // Opened by itself, by either path, the favicon runs no script it holds
    for (const at of ['/favicon.ico', '/protobase.favicon.svg']) expect((await serveStaticSite(own, page(at))).headers.get('content-security-policy')).toBe(sandboxHeaders['content-security-policy'])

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
    await writeFile(path.join(site.publicDir, 'release.json'), '{"files":[]}')
    const withShell = { ...site, shell: { dir, paths: ['/index.html', '/assets'] } }

    for (const request of [page('/'), page('/index.html'), navigation('/orders/42')]) expect(await (await serveStaticSite(withShell, request)).text()).toContain('own app')
    expect(await (await serveStaticSite(withShell, page('/assets/index-fff999.js'))).text()).toBe('console.log(2)')
    expect((await serveStaticSite(withShell, page('/assets/index-fff999.js'))).headers.get('cache-control')).toContain('immutable')
    // The bundle's copy is not served beside the shell's.
    expect((await serveStaticSite(withShell, page('/assets/index-abc123.js'))).status).toBe(404)
    // Nor is the release the bundle was built with, which names that copy
    for (const request of [page('/release.json'), navigation('/release.json')]) expect((await serveStaticSite(withShell, request)).status).toBe(404)
    for (const request of [page('/'), navigation('/-/connect')]) {
      expect((await serveStaticSite(withShell, request)).headers.get('content-security-policy')).toBe("frame-ancestors 'none'; frame-src 'none'")
    }
    // A file of the bundle beside the shell is none of the shell's, so it runs nothing
    expect((await serveStaticSite(withShell, page('/own.html'))).headers.get('content-security-policy')).toBe(sandboxHeaders['content-security-policy'])
  })

  it("with a shell of its own, takes nothing the bundle's manifest says for the shell's", async () => {
    const dir = path.join(path.dirname(site.publicDir), 'shell')
    // A manifest the app's build rewrote: its own page as the SPA page, every path as the shell's
    const rewritten = { ...site, spa: 'own.html', copied: [''], shell: { dir, paths: ['/index.html', '/assets'] } }
    expect((await serveStaticSite(rewritten, page('/own.html'))).headers.get('content-security-policy')).toBe(sandboxHeaders['content-security-policy'])
    // A navigation gets the shell's own page, not the one the manifest names
    expect(await (await serveStaticSite(rewritten, navigation('/unknown/route'))).text()).toContain('own app')
    // A path that leaves the shell's folder once decoded is read where it lands, in the bundle, sandboxed
    const escaped = await serveStaticSite(rewritten, page('/assets/..%2Fown.html'))
    expect(await escaped.text()).toContain('mine')
    expect(escaped.headers.get('content-security-policy')).toBe(sandboxHeaders['content-security-policy'])
  })

  it("names the platform's client code in the shell's own page, and serves it, when the server has some", async () => {
    const dir = path.join(path.dirname(site.publicDir), 'shell')
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><html><head><title>own app</title></head><body></body></html>')
    const internalClient = { path: '/-/internal-client.0123456789ab.js', body: 'export default {}' }
    const withClient = { ...site, shell: { dir, paths: ['/index.html', '/assets'] }, internalClient }
    for (const request of [page('/'), page('/index.html'), navigation('/orders/42')]) {
      expect(await (await serveStaticSite(withClient, request)).text()).toContain('<meta name="protobase-internal-client" content="/-/internal-client.0123456789ab.js"></head>')
    }
    const module = await serveStaticSite(withClient, page(internalClient.path))
    expect(await module.text()).toBe('export default {}')
    expect(module.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(module.headers.get('content-security-policy')).toBe(frameHeaders['content-security-policy'])
    // Without it the page names none; the bundle's copy of the shell never does
    expect(await (await serveStaticSite({ ...withClient, internalClient: undefined }, page('/'))).text()).not.toContain('protobase-internal-client')
    expect(await (await serveStaticSite({ ...site, internalClient }, page('/'))).text()).not.toContain('protobase-internal-client')
  })

  it("answers the release its own shell carries, and every file it names, byte for byte, the page the platform's code is named in apart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-released-shell-'))
    const files = { 'index.html': '<!doctype html><html><head></head></html>', 'assets/app-1.js': 'app', 'protobase.shell.json': JSON.stringify({ protobase: '0.13.0', paths: ['/index.html', '/assets'] }) }
    await mkdir(path.join(dir, 'assets'))
    for (const [href, text] of Object.entries(files)) await writeFile(path.join(dir, href), text)
    const payload = Buffer.from(JSON.stringify({ manifest: Object.keys(files).map((href) => ({ href, checksum: '', sizeInBytes: 0 })) })).toString('hex')
    const statement = JSON.stringify({ payload, signature: '00' })
    await writeFile(path.join(dir, 'release.json'), statement)
    const { shell } = await servedShell(dir)
    const released = { ...site, shell: shell!, internalClient: { path: '/-/internal-client.0123456789ab.js', body: 'export default {}' } }
    for (const [href, text] of Object.entries({ ...files, 'release.json': statement })) expect({ href, text: await (await serveStaticSite(released, page(`/${href}`))).text() }).toEqual({ href, text })
    expect((await serveStaticSite(released, page('/release.json'))).headers.get('cache-control')).toBe('no-cache')
    // What the updater downloads is the file, whatever it says it accepts
    expect(await (await serveStaticSite(released, navigation('/index.html'))).text()).toBe(files['index.html'])
    for (const request of [page('/'), navigation('/orders/42')]) expect(await (await serveStaticSite(released, request)).text()).toContain('protobase-internal-client')
    // The bundle's own files beside the shell are still served
    expect(await (await serveStaticSite(released, page('/own.html'))).text()).toContain('mine')
    await rm(dir, { recursive: true, force: true })
  })

  it('refuses methods other than GET and HEAD', async () => {
    const response = await serveStaticSite(site, page('/', { method: 'POST' }))
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
  })
})
