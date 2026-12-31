import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ViteDevServer } from 'vite'
import { uiPackageDir } from '../project/admin-app'
import { apiForward } from './api-forward'
import { createAppServer } from './app-server'
import { devModuleUrl } from './dev-module-url'
import { devHost } from './loopback'

// Stands in for the API process, answering preflights as `protobase serve` does for an app with a mobile section.
const allowed = 'capacitor://localhost'
const stubApi = () =>
  createServer((request, response) => {
    const origin = request.headers.origin
    response.writeHead(204, origin === allowed ? { 'access-control-allow-origin': origin, vary: 'Origin' } : { vary: 'Origin' }).end()
  })

const listen = (server: Server) => new Promise<number>((resolve) => server.listen(0, devHost, () => resolve((server.address() as AddressInfo).port)))

describe('the dev server', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'protobase-app-server-'))
  const platform = `${dir}-platform`
  const api = stubApi()
  const front = createServer()
  let vite: ViteDevServer
  let url: string

  beforeAll(async () => {
    mkdirSync(path.join(dir, '.protobase', 'postgres'), { recursive: true })
    writeFileSync(path.join(dir, '.protobase', 'postgres', 'password'), 'secret\n')
    writeFileSync(path.join(dir, '.env'), 'PROTOBASE_SECRET=secret\n')
    writeFileSync(path.join(dir, 'notes.txt'), 'notes\n')
    const apiPort = await listen(api)
    mkdirSync(platform)
    writeFileSync(path.join(platform, 'badge.ts'), 'document.body.append("badge")\n')
    writeFileSync(path.join(platform, 'frames.ts'), "import { frame } from '@protobase/layout'\nexport const Badge = frame('Badge', { bundle: './badge.ts' })\n")
    vite = await createAppServer({ appDir: dir, projectDir: dir, extensions: [{ dir: platform }], port: 0, cacheDir: path.join(dir, '.vite'), allowedHosts: [] }, [apiForward(() => Promise.resolve(apiPort), 1)])
    front.on('request', vite.middlewares)
    url = `http://${devHost}:${await listen(front)}`
  })

  afterAll(async () => {
    await vite.close()
    front.close()
    api.close()
    for (const each of [dir, platform]) rmSync(each, { recursive: true, force: true })
  })

  const preflight = (origin: string) =>
    fetch(`${url}/api/v1/meta`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' } })

  it('leaves an API preflight to the API, which allows the mobile app', async () => {
    const response = await preflight(allowed)
    expect(response.headers.get('access-control-allow-origin')).toBe(allowed)
  })

  it('gives an origin the API refuses no allow header', async () => {
    for (const origin of ['https://evil.example.com', 'http://localhost:3000']) {
      const response = await preflight(origin)
      expect(response.headers.get('access-control-allow-origin')).toBeNull()
    }
  })

  it("draws a frame an extension's folder declares", async () => {
    const page = await fetch(`${url}/frames/Badge.html`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('badge')
    expect((await fetch(`${url}/frames/Nowhere.html`)).status).toBe(404)
  })

  // Vite answers a JSON import with JavaScript, which browsers refuse for an import that asks for JSON.
  it("serves the admin app's texts as the JavaScript their imports ask for", async () => {
    const texts = await (await fetch(`${url}${devModuleUrl(path.join(uiPackageDir, 'src/locale/texts.ts'))}`)).text()
    const [catalogue] = /[^"]*\/en\.json[^"]*/.exec(texts)!
    expect((await fetch(`${url}${catalogue}`)).headers.get('content-type')).toBe('text/javascript')
    expect(texts).not.toMatch(/type: "json"/)
  })

  it("serves the project's files but not its PostgreSQL's password, nor what Vite keeps back", async () => {
    const served = (file: string) => fetch(`${url}${devModuleUrl(path.join(dir, file))}`).then((response) => response.status)
    expect(await served('notes.txt')).toBe(200)
    expect(await served('.protobase/postgres/password')).toBe(403)
    expect(await served('.env')).toBe(403)
  })
})
