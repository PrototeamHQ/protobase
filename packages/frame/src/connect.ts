import { envelope, isProtocolMessage, type FrameInit, type HostMessage } from './protocol'

/** How long the frame waits for the host's `init` before it gives up. */
export const initTimeoutMs = 10_000

/**
 * Asks the page around the frame for its `init`: posts `ready` to the parent window, which answers once, with the
 * MessagePort both talk over afterwards. Rejects when no host answers in time, such as when the page is opened alone.
 */
export const handshake = (target: Window = window.parent, own: Pick<Window, 'addEventListener' | 'removeEventListener'> = window) =>
  new Promise<{ init: FrameInit; port: MessagePort }>((resolve, reject) => {
    const timer = setTimeout(() => {
      own.removeEventListener('message', receive)
      reject(new Error('No Protobase app answered the frame: open it as a frame element of the app'))
    }, initTimeoutMs)
    const receive = (event: MessageEvent) => {
      if (event.source !== target || !isProtocolMessage(event.data) || event.data.kind !== 'init' || !event.ports[0]) return
      clearTimeout(timer)
      own.removeEventListener('message', receive)
      const { protobase: _protocol, v: _version, kind: _kind, ...init } = event.data as Extract<HostMessage, { kind: 'init' }>
      resolve({ init, port: event.ports[0] })
    }
    own.addEventListener('message', receive)
    // The frame's origin is opaque, and the host's is not the frame's to know: the host tells its own frame by its window
    target.postMessage(envelope({ kind: 'ready' }), '*')
  })
