import { applyTheme } from './apply-theme'
import { reportHeight } from './auto-height'
import { handshake } from './connect'
import { followLinks } from './follow-links'
import { pendingAnswers } from './pending'
import { envelope, isProtocolMessage, maxLinks, type FrameChange, type FrameContext, type FrameDestination, type FrameForm, type FrameInit, type FrameReads, type FrameRequest, type FrameSize, type FrameTheme, type HostMessage } from './protocol'

/** How an action the frame asked for went: `problem` says why it did not run or failed. */
export type ActionOutcome = { ok: boolean; problem?: string }

type Listeners = {
  context: (context: FrameContext) => void
  reads: (reads: FrameReads) => void
  theme: (theme: FrameTheme) => void
  size: (size: FrameSize) => void
  form: (form: FrameForm) => void
  changes: (changes: FrameChange[]) => void
  error: (code: string, about?: string) => void
}

export type FrameClient = {
  /** The props its element gives it. */
  readonly props: Record<string, unknown>
  readonly locale: string
  /** What it sits in, the rows of its reads, the theme, its size and the field it edits, kept current. */
  readonly context: FrameContext
  readonly reads: FrameReads
  readonly theme: FrameTheme
  readonly size: FrameSize
  readonly form: FrameForm | undefined
  /** Hears each change the host sends; returns a function that stops listening. */
  on: <K extends keyof Listeners>(event: K, listener: Listeners[K]) => () => void
  /** Sets the value of the field it edits, which the host keeps as the form's draft until Save. */
  setValue: (value: unknown) => void
  /** Says whether the value it holds can be saved, and why not; Save waits for a valid one. */
  setValidity: (valid: boolean, message?: string) => void
  /**
   * Asks the host to run one of its declared actions, on the record around it or on the row `key` of a read or the list,
   * as its button would: asking the person first when it has a confirm, inputs or a dialog.
   */
  runAction: (name: string, on?: { read?: string; key?: string }) => Promise<ActionOutcome>
  /**
   * Asks the host for the real addresses of places to link to, in order: an address of the app, or a web or mail link;
   * `undefined` for one the app cannot follow. Put each on an `<a href>`: a click on it goes there through the host, in
   * place or, for a middle or modified click, in a new tab, and the browser previews, copies and opens it as any link.
   */
  links: (destinations: FrameDestination[]) => Promise<(string | undefined)[]>
  /** Asks the host to go to an address of the app, or a URL, in a new tab when `newTab`. */
  navigate: (destination: FrameDestination, options?: { newTab?: boolean }) => void
  /** Takes the keyboard, as an editor surface does, or gives it back. */
  focus: (take: boolean) => void
  /** Asks the host for a ticket from one of its declared ticket functions, to connect one of its sockets with. */
  ticket: (fn: string, body?: Record<string, unknown>) => Promise<string>
  /**
   * Opens the socket of one of its declared socket functions: with a ticket of one of its ticket functions, as the URL's
   * `ticket` parameter, or, given options, with the app's own socket ticket, which seals its `params`, such as the record
   * it is about, as the socket's query, checked against the function's declared query schema.
   */
  socket: SocketOpener
  /** Reads the content of a sibling of the file it opened (`context.file.siblings`), by its name, as the app reads files. */
  readFile: (name: string) => Promise<Blob>
}

/** Opens a declared socket with a ticket of the frame's own, or with the app's socket ticket and its params. */
export type SocketOpener = {
  (fn: string, ticket: string, protocols?: string | string[]): WebSocket
  (fn: string, options?: SocketOptions): Promise<WebSocket>
}

export type SocketOptions = {
  /** The socket's parameters by name, which it gets as its query, fixed once the app gave the ticket. */
  params?: Record<string, string>
  protocols?: string | string[]
}

/**
 * Connects the frame to the app around it: resolves once the host sent its props, context, reads and theme, which
 * stay current as the host sends changes. It puts the theme on the page and reports the page's height as it changes.
 * `windows` stand in for the parent window and its own, for tests.
 */
export const connect = async (windows: { host?: Window; own?: Pick<Window, 'addEventListener' | 'removeEventListener'> } = {}): Promise<FrameClient> => {
  const { init, port } = await handshake(windows.host, windows.own)
  const state: FrameInit = { ...init }
  const listeners = new Map<keyof Listeners, Set<(...args: unknown[]) => void>>()
  const emit = <K extends keyof Listeners>(event: K, ...args: Parameters<Listeners[K]>) => listeners.get(event)?.forEach((listener) => listener(...args))
  const actions = pendingAnswers<ActionOutcome>()
  const tickets = pendingAnswers<{ ok: boolean; ticket?: string; problem?: string }>()
  const links = pendingAnswers<(string | null)[]>()
  const files = pendingAnswers<{ ok: boolean; content?: Blob; problem?: string }>()
  const send = (request: FrameRequest) => port.postMessage(envelope(request))
  const navigate = (destination: FrameDestination, newTab: boolean) => send({ kind: 'navigate', newTab, ...destination })
  // The places the host built a link to, by the address it built
  const linked = new Map<string, FrameDestination>()

  port.onmessage = (event: MessageEvent) => {
    if (!isProtocolMessage(event.data)) return
    const message = event.data as HostMessage
    switch (message.kind) {
      case 'context':
        state.context = message.context
        return emit('context', message.context)
      case 'reads':
        state.reads = message.reads
        return emit('reads', message.reads)
      case 'theme':
        state.theme = message.theme
        applyTheme(message.theme)
        return emit('theme', message.theme)
      case 'size':
        state.size = message.size
        return emit('size', message.size)
      case 'form.reset':
        if (!state.form) return
        state.form = { ...state.form, value: message.value, dirty: false }
        return emit('form', state.form)
      case 'form.state':
        if (!state.form) return
        state.form = { ...state.form, readOnly: message.readOnly, invalid: message.invalid, dirty: message.dirty }
        return emit('form', state.form)
      case 'action.done':
        return actions.settle(message.id, { ok: message.ok, ...(message.problem !== undefined && { problem: message.problem }) })
      case 'ticket.done':
        return tickets.settle(message.id, message)
      case 'links.done':
        return links.settle(message.id, message.hrefs)
      case 'file.done':
        return files.settle(message.id, message)
      case 'changes':
        return emit('changes', message.changes)
      case 'error':
        return emit('error', message.code, message.about)
      default:
        return
    }
  }
  applyTheme(state.theme)
  reportHeight((height) => send({ kind: 'height', height }))
  followLinks(linked, navigate)

  const ticketOf = async (fn: string, body?: Record<string, unknown>, params?: Record<string, string>) => {
    const id = tickets.id()
    send({ kind: 'ticket', id, function: fn, ...(body && { body }), ...(params && { params }) })
    const answer = await tickets.wait(id)
    if (!answer.ok || answer.ticket === undefined) throw new Error(answer.problem ?? `The app gave no ticket from ${fn}`)
    return answer.ticket
  }
  const openSocket = (url: string, ticket: string, protocols?: string | string[]) => {
    const address = new URL(url)
    address.searchParams.set('ticket', ticket)
    return new WebSocket(address, protocols)
  }

  return {
    props: state.props,
    locale: state.locale,
    get context() {
      return state.context
    },
    get reads() {
      return state.reads
    },
    get theme() {
      return state.theme
    },
    get size() {
      return state.size
    },
    get form() {
      return state.form
    },
    on: (event, listener) => {
      const set = listeners.get(event) ?? new Set()
      listeners.set(event, set.add(listener as never))
      return () => void set.delete(listener as never)
    },
    setValue: (value) => {
      if (state.form) state.form = { ...state.form, value, dirty: true }
      send({ kind: 'form.set', value })
    },
    setValidity: (valid, message) => send({ kind: 'form.validity', valid, ...(message !== undefined && { message }) }),
    runAction: (name, on = {}) => {
      const id = actions.id()
      send({ kind: 'action.run', id, name, ...on })
      return actions.wait(id)
    },
    links: async (destinations) => {
      const parts = Array.from({ length: Math.ceil(destinations.length / maxLinks) }, (_, part) => destinations.slice(part * maxLinks, (part + 1) * maxLinks))
      const hrefs = (
        await Promise.all(
          parts.map((part) => {
            const id = links.id()
            send({ kind: 'links', id, destinations: part })
            return links.wait(id)
          }),
        )
      ).flat()
      return destinations.map((destination, index) => {
        const href = hrefs[index]
        if (typeof href !== 'string') return
        linked.set(href, destination)
        return href
      })
    },
    navigate: (destination, options = {}) => navigate(destination, options.newTab ?? false),
    focus: (take) => send({ kind: 'focus', take }),
    ticket: (fn, body) => ticketOf(fn, body),
    socket: ((fn: string, ticket?: string | SocketOptions, protocols?: string | string[]) => {
      const url = state.sockets?.[fn]
      if (url === undefined) throw new Error(`"${fn}" is not one of the frame's declared sockets`)
      if (typeof ticket === 'string') return openSocket(url, ticket, protocols)
      return ticketOf(fn, undefined, ticket?.params).then((given) => openSocket(url, given, ticket?.protocols))
    }) as SocketOpener,
    readFile: async (name) => {
      const id = files.id()
      send({ kind: 'file.read', id, name })
      const answer = await files.wait(id)
      if (!answer.ok || answer.content === undefined) throw new Error(answer.problem ?? `The app read no file ${name}`)
      return answer.content
    },
  }
}
