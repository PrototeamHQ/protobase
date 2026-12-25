// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connect } from './frame-client'
import { envelope, frameRequest, isReady, type FrameInit } from './protocol'

const init: FrameInit = {
  props: { title: 'Open' },
  context: { resource: 'tasks', record: { key: '7', record: { id: 7, title: 'Ship' } } },
  reads: { tasks: [{ id: 7 }] },
  theme: { mode: 'dark', tokens: { '--color-primary': 'oklch(0.6 0.2 260)' } },
  size: { width: 800, compact: false },
  locale: 'en',
  form: { value: 'a', readOnly: false, invalid: false, dirty: false },
  sockets: { console: 'wss://app.test/api/functions/console' },
}

// A host as the app is one: it answers `ready` from its frame's window with `init` and a port, and keeps the other end
const fakeHost = () => {
  const channel = new MessageChannel()
  const received: unknown[] = []
  channel.port1.onmessage = (event) => received.push(frameRequest(event.data))
  const listeners = new Set<(event: MessageEvent) => void>()
  const own = { addEventListener: (_: string, listener: (event: MessageEvent) => void) => void listeners.add(listener), removeEventListener: (_: string, listener: (event: MessageEvent) => void) => void listeners.delete(listener) }
  const host = {
    postMessage: (data: unknown) => {
      if (!isReady(data)) return
      for (const listener of listeners) listener({ source: host, data: envelope({ kind: 'init', ...init }), ports: [channel.port2] } as unknown as MessageEvent)
    },
  } as unknown as Window
  return { host, own: own as never, port: channel.port1, received }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 10))

describe('connect', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('takes the host\'s init, puts its theme on the page and reports the page\'s height', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    expect(frame.props).toEqual({ title: 'Open' })
    expect(frame.context.record?.key).toBe('7')
    expect(frame.theme).toEqual(init.theme)
    expect(document.documentElement.style.colorScheme).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    // The report crosses a message channel, which delivers it once the page's own work is done
    await vi.waitFor(() => expect(fake.received).toEqual([{ kind: 'height', height: 0 }]))
  })

  it('keeps what the host sends current and tells listeners', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    const heard: unknown[] = []
    frame.on('reads', (reads) => heard.push(reads))
    frame.on('theme', (theme) => heard.push(theme.mode))
    fake.port.postMessage(envelope({ kind: 'reads', reads: { tasks: [{ id: 8 }] } }))
    fake.port.postMessage(envelope({ kind: 'form.reset', value: 'saved' }))
    const theme = { mode: 'light', tokens: { '--color-primary': '#123456' } } as const
    fake.port.postMessage(envelope({ kind: 'theme', theme }))
    await settled()
    expect(heard).toEqual([{ tasks: [{ id: 8 }] }, 'light'])
    expect(frame.reads).toEqual({ tasks: [{ id: 8 }] })
    expect(frame.form).toEqual({ value: 'saved', readOnly: false, invalid: false, dirty: false })
    expect(frame.theme).toEqual(theme)
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('asks the host to run an action and resolves with how it went', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    const outcome = frame.runAction('open_task', { read: 'tasks', key: '7' })
    await settled()
    expect(fake.received.at(-1)).toEqual({ kind: 'action.run', id: 'r1', name: 'open_task', read: 'tasks', key: '7' })
    fake.port.postMessage(envelope({ kind: 'action.done', id: 'r1', ok: false, problem: 'Not allowed' }))
    await expect(outcome).resolves.toEqual({ ok: false, problem: 'Not allowed' })
  })

  it('reads a sibling of the file it opened through the host, and says why it could not', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    const read = frame.readFile('report.md')
    await settled()
    expect(fake.received.at(-1)).toEqual({ kind: 'file.read', id: 'r1', name: 'report.md' })
    // A Blob of the runtime, as the host's fetch reads it: jsdom's does not cross a MessagePort as a Blob
    fake.port.postMessage(envelope({ kind: 'file.done', id: 'r1', ok: true, content: await new Response('# Report').blob() }))
    await expect(read.then((blob) => blob.text())).resolves.toBe('# Report')
    const missing = frame.readFile('nope.md')
    await settled()
    fake.port.postMessage(envelope({ kind: 'file.done', id: 'r2', ok: false, problem: 'nope.md could not be read' }))
    await expect(missing).rejects.toThrow('nope.md could not be read')
  })

  it('sets the form value, and opens only declared sockets with a ticket', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    frame.setValue('b')
    expect(frame.form?.dirty).toBe(true)
    await settled()
    expect(fake.received.at(-1)).toEqual({ kind: 'form.set', value: 'b' })
    expect(() => frame.socket('other', 't')).toThrow('not one of the frame\'s declared sockets')
  })

  it("opens a declared socket with the app's socket ticket, asking for it with the socket's params", async () => {
    const opened: string[] = []
    vi.stubGlobal('WebSocket', class {
      constructor(address: URL) {
        opened.push(String(address))
      }
    })
    const fake = fakeHost()
    const frame = await connect(fake)
    const socket = frame.socket('console', { params: { vm_id: 'vm-1' } })
    await settled()
    expect(fake.received.at(-1)).toEqual({ kind: 'ticket', id: 'r1', function: 'console', params: { vm_id: 'vm-1' } })
    fake.port.postMessage(envelope({ kind: 'ticket.done', id: 'r1', ok: true, ticket: 'pbst.sealed' }))
    await socket
    expect(opened).toEqual(['wss://app.test/api/functions/console?ticket=pbst.sealed'])
    const refused = frame.socket('console')
    await settled()
    fake.port.postMessage(envelope({ kind: 'ticket.done', id: 'r2', ok: false, problem: 'console gave no ticket' }))
    await expect(refused).rejects.toThrow('console gave no ticket')
    expect(() => frame.socket('other', {})).toThrow("not one of the frame's declared sockets")
  })

  it('asks for the addresses of many links in parts the host takes, and gives them in order', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    const hrefs = frame.links(Array.from({ length: 501 }, (_, at) => ({ href: `https://example.com/${at}` })))
    await settled()
    const asked = fake.received.filter((each) => (each as { kind: string }).kind === 'links') as { id: string; destinations: { href: string }[] }[]
    expect(asked.map(({ destinations }) => destinations.length)).toEqual([500, 1])
    for (const { id, destinations } of asked.toReversed()) fake.port.postMessage(envelope({ kind: 'links.done', id, hrefs: destinations.map(({ href }) => href) }))
    const got = await hrefs
    expect([got.length, got[0], got[500]]).toEqual([501, 'https://example.com/0', 'https://example.com/500'])
  })

  it('gets the real addresses of its links, and follows a click on one through the host', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    const task = { to: { kind: 'record', resource: 'tasks', key: '7' } }
    const hrefs = frame.links([task, { href: 'javascript:alert(1)' }])
    await settled()
    expect(fake.received.at(-1)).toEqual({ kind: 'links', id: 'r1', destinations: [task, { href: 'javascript:alert(1)' }] })
    fake.port.postMessage(envelope({ kind: 'links.done', id: 'r1', hrefs: ['https://app.test/tasks/7', null] }))
    await expect(hrefs).resolves.toEqual(['https://app.test/tasks/7', undefined])

    const link = document.createElement('a')
    link.href = 'https://app.test/tasks/7'
    link.append(document.createElement('span'))
    document.body.append(link)
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.firstChild!.dispatchEvent(plain)
    link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    await settled()
    expect(plain.defaultPrevented).toBe(true)
    expect(fake.received.slice(-2)).toEqual([
      { kind: 'navigate', newTab: false, ...task },
      { kind: 'navigate', newTab: true, ...task },
    ])

    const other = document.createElement('a')
    other.href = 'https://elsewhere.test/'
    document.body.append(other)
    const unknown = new MouseEvent('click', { bubbles: true, cancelable: true })
    other.dispatchEvent(unknown)
    expect(unknown.defaultPrevented).toBe(false)
  })

  it('hears the changes the host passes on', async () => {
    const fake = fakeHost()
    const frame = await connect(fake)
    const heard: unknown[] = []
    frame.on('changes', (changes) => heard.push(changes))
    fake.port.postMessage(envelope({ kind: 'changes', changes: [{ resource: 'tasks', key: '7', operation: 'update' }] }))
    await settled()
    expect(heard).toEqual([[{ resource: 'tasks', key: '7', operation: 'update' }]])
  })
})
