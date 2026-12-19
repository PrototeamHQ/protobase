import { describe, expect, it, vi } from 'vitest'
import { envelope } from '@protobase/frame/protocol'
import { startFrameSession } from './frame-session'

const init = { props: {}, context: {}, reads: {}, theme: { mode: 'light' as const, tokens: {} }, size: { width: 600, compact: false }, locale: 'en' }

// A window the host listens on, and the frame's window, which keeps what the host posts to it
const fakes = () => {
  const listeners = new Set<(event: MessageEvent) => void>()
  const host = { addEventListener: (_: string, listener: (event: MessageEvent) => void) => void listeners.add(listener), removeEventListener: (_: string, listener: (event: MessageEvent) => void) => void listeners.delete(listener) }
  const posted: Array<{ data: unknown; ports: MessagePort[] }> = []
  const frame = { postMessage: (data: unknown, _origin: string, ports: MessagePort[]) => posted.push({ data, ports }) } as unknown as Window
  const deliver = (source: unknown, data: unknown) => listeners.forEach((listener) => listener({ source, data } as MessageEvent))
  return { host: host as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>, frame, posted, deliver, listeners }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 10))

describe('startFrameSession', () => {
  it("answers its own frame's ready with init and a port, and hears its requests on the port only", async () => {
    const { host, frame, posted, deliver } = fakes()
    const onRequest = vi.fn()
    const onStarted = vi.fn()
    startFrameSession({ frameWindow: () => frame, init: () => init, onRequest, onStarted, host })
    deliver({}, envelope({ kind: 'ready' }))
    expect(posted).toEqual([])
    deliver(frame, envelope({ kind: 'ready' }))
    expect(onStarted).toHaveBeenCalledOnce()
    expect(posted[0]!.data).toMatchObject({ protobase: 'frame', v: 1, kind: 'init', locale: 'en' })
    const port = posted[0]!.ports[0]!
    port.postMessage(envelope({ kind: 'height', height: 400 }))
    await settled()
    expect(onRequest).toHaveBeenCalledWith({ kind: 'height', height: 400 }, expect.any(Function))
    // A second ready gets no second port
    deliver(frame, envelope({ kind: 'ready' }))
    expect(posted).toHaveLength(1)
    port.close()
  })

  it('answers a request it cannot read with an error', async () => {
    const { host, frame, posted, deliver } = fakes()
    startFrameSession({ frameWindow: () => frame, init: () => init, onRequest: vi.fn(), onStarted: vi.fn(), host })
    deliver(frame, envelope({ kind: 'ready' }))
    const port = posted[0]!.ports[0]!
    const answers: unknown[] = []
    port.onmessage = (event) => answers.push(event.data)
    port.postMessage(envelope({ kind: 'cookies.read' }))
    await settled()
    expect(answers).toEqual([envelope({ kind: 'error', code: 'unknown-kind' })])
    port.close()
  })

  it('stops listening when stopped', () => {
    const { host, frame, deliver, listeners } = fakes()
    const session = startFrameSession({ frameWindow: () => frame, init: () => init, onRequest: vi.fn(), onStarted: vi.fn(), host })
    session.stop()
    expect(listeners.size).toBe(0)
    deliver(frame, envelope({ kind: 'ready' }))
  })
})
