import type { Browser, Page } from 'playwright'
import { afterAll, beforeAll, describe, it } from 'vitest'
import type { LiveKitBackend } from '@protobase/server'
import type { PostgresDatabase } from '../../test-support/postgres-database'
import { connectGiveUpMs } from '../../packages/ui/src/calls/call-layout'
import { callsDatabase, callViewPage, launchCallBrowser } from './support/call-browsers'
import { startCallServer } from './support/call-server'

// The app's own call view in a call through a real LiveKit server, as `calls-relay.test.ts` starts it.
const backend: LiveKitBackend = {
  kind: 'livekit',
  url: process.env.LIVEKIT_URL ?? 'ws://127.0.0.1:7880',
  apiKey: process.env.LIVEKIT_API_KEY ?? 'devkey',
  apiSecret: process.env.LIVEKIT_API_SECRET ?? 'secretsecretsecretsecretsecretsecret',
}

describe('the call view with a media server', () => {
  let database: PostgresDatabase
  let server: Awaited<ReturnType<typeof startCallServer>>
  let browser: Browser

  beforeAll(async () => {
    database = await callsDatabase()
    server = await startCallServer({ calls: { backend }, db: database.db, page: await callViewPage() })
    browser = await launchCallBrowser('chromium')
  })

  afterAll(async () => {
    await browser?.close()
    await server?.close()
    await database?.close()
  })

  /** A member's page, in the call after Join. */
  const join = async (query: string) => {
    const page = await browser.newPage()
    page.setDefaultTimeout(10_000)
    page.on('pageerror', (error) => console.error(error))
    await page.goto(`${server.origin}/?${query}`)
    await page.getByRole('button', { name: 'Join call' }).click()
    await page.getByRole('toolbar').waitFor()
    return page
  }
  const notices = (page: Page) => page.getByRole('status').getByRole('paragraph').allTextContents()
  const tiles = (page: Page) => page.getByRole('figure').evaluateAll((figures) => figures.map((figure) => figure.getAttribute('aria-label')))

  it.concurrent('sends the microphone in a call that allows only that, with no camera', async ({ expect }) => {
    const call = `call=${crypto.randomUUID()}&publish=microphone`
    const ann = await join(`as=ann&${call}`)
    const bob = await join(`as=bob&${call}`)
    await expect.poll(() => bob.locator('audio').count(), { timeout: 15_000 }).toBe(1)
    expect(await ann.getByRole('button', { name: 'Microphone' }).count()).toBe(1)
    expect(await ann.getByRole('button', { name: 'Camera' }).count()).toBe(0)
    expect(await notices(ann)).toEqual([])
  })

  it.concurrent('tells someone who may send nothing that they only listen', async ({ expect }) => {
    const vera = await join(`as=vera&call=${crypto.randomUUID()}&role=listener`)
    await expect.poll(() => notices(vera)).toEqual(['You can only listen in this call.'])
    // A listener can choose a speaker, but has no microphone, camera or sharing controls.
    await vera.getByRole('button', { name: 'Devices' }).click()
    const dialog = vera.getByRole('dialog')
    await dialog.getByRole('combobox', { name: 'Speaker' }).waitFor()
    expect(await dialog.getByRole('combobox').count()).toBe(1)
    expect(await vera.getByRole('toolbar', { includeHidden: true }).locator('button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))).toEqual(['Devices'])
  })

  it.concurrent('shows each person once, by their name', async ({ expect }) => {
    const call = `call=${crypto.randomUUID()}`
    const ann = await join(`as=ann&${call}`)
    const bob = await join(`as=bob&${call}`)
    await expect.poll(() => tiles(ann)).toEqual(['Ann Lee (You)', 'Bob Stone'])
    await expect.poll(() => tiles(bob)).toEqual(['Ann Lee', 'Bob Stone (You)'])
  })

  it.concurrent('says of nobody it receives that it cannot connect to them, once their 15 seconds are over', async ({ expect }) => {
    const call = `call=${crypto.randomUUID()}`
    const ann = await join(`as=ann&${call}`)
    await join(`as=bob&${call}`)
    await expect.poll(() => ann.locator('audio').count()).toBe(1)
    await ann.waitForTimeout(connectGiveUpMs + 2000)
    expect(await ann.getByText(/^Cannot connect/).count()).toBe(0)
  })
})
