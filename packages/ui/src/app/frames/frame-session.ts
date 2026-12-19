import { envelope, frameRequest, isReady, type FrameInit, type FrameRequest, type HostMessage } from '@protobase/frame/protocol'

/** A message the host sends, without the protocol's envelope. */
export type HostSend = HostMessage extends infer M ? (M extends HostMessage ? Omit<M, 'protobase' | 'v'> : never) : never

export type FrameSessionInput = {
  /** The window of the one iframe the host mounted, once it is in the page. */
  frameWindow: () => Window | null | undefined
  /** What the frame gets as it starts, read when it asks. */
  init: () => FrameInit
  /** Hears each request the frame makes over its port; `send` answers it. */
  onRequest: (request: FrameRequest, send: (message: HostSend) => void) => void
  /** Hears that the frame started: it asked for and got its `init`. */
  onStarted: () => void
  /** The window the host listens on, `window` by default; for tests. */
  host?: Pick<Window, 'addEventListener' | 'removeEventListener'>
}

/**
 * The host's end of the protocol with one frame. It hears only its own iframe's first `ready`, on the window, and
 * answers with `init` and a MessagePort; afterwards it talks only over that port, which no other window holds. A
 * message it cannot read gets an `unknown-kind` error. Returns how to send to the frame once it started, and to stop.
 */
export const startFrameSession = ({ frameWindow, init, onRequest, onStarted, host = window }: FrameSessionInput) => {
  let port: MessagePort | undefined
  const send = (message: HostSend) => port?.postMessage(envelope(message))

  const receive = (event: MessageEvent) => {
    const own = frameWindow()
    if (!own || event.source !== own || !isReady(event.data) || port) return
    const channel = new MessageChannel()
    port = channel.port1
    port.onmessage = (message: MessageEvent) => {
      const request = frameRequest(message.data)
      if (request === undefined) return
      if (request === 'unknown') return send({ kind: 'error', code: 'unknown-kind' })
      onRequest(request, send)
    }
    // The frame's origin is opaque, so no target origin names it: the message goes to this iframe's window alone
    own.postMessage(envelope({ kind: 'init', ...init() }), '*', [channel.port2])
    onStarted()
  }
  host.addEventListener('message', receive)

  return {
    send,
    stop: () => {
      host.removeEventListener('message', receive)
      port?.close()
      port = undefined
    },
  }
}
