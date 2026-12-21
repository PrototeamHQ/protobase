// Version 1 of the protocol between a frame element and the app that hosts it. The frame's page has an opaque origin,
// so the host trusts no origin: it answers the first `ready` its own iframe's window posts with `init` and a
// MessagePort, and both sides talk only over that port afterwards. Each side drops a message whose version or kind it
// does not know.

export const frameProtocol = 'frame'
export const frameProtocolVersion = 1

type Envelope = { protobase: typeof frameProtocol; v: typeof frameProtocolVersion }

/** A record as the frame gets it: its key as the address carries it, and its fields the caller may read. */
export type FrameRecord = { key: string; record: Record<string, unknown> }

/** The rows of each of the frame's declared reads, by the read's name. */
export type FrameReads = Record<string, Record<string, unknown>[]>

/**
 * A sibling of the file a viewer opened, a file it may refer to by name, such as a report's image: its name, media type
 * and size, and the key of its record and its file field, the record address `{ kind: 'record', resource, key, file }`
 * that links to it. `readFile` reads its content.
 */
export type FrameSibling = { name: string; type: string; size?: number; key: string | number | (string | number)[]; field: string }

/**
 * What the frame sits in: the resource and record around it, the rows of the list display it draws, or the file the
 * viewer opened, with its siblings nearest first. Each only where its slot gives it.
 */
export type FrameContext = {
  resource?: string
  record?: FrameRecord
  list?: { rows: FrameRecord[]; total?: number }
  file?: { name: string; type: string; content: Blob; siblings: FrameSibling[] }
}

/** The app's theme: light or dark, and its CSS custom properties, such as `--color-primary`. */
export type FrameTheme = { mode: 'light' | 'dark'; tokens: Record<string, string> }

/** How wide the frame is, in CSS pixels, and whether it is a phone's width, to lay out for. */
export type FrameSize = { width: number; compact: boolean }

/** The field a form frame edits: its value, and whether it is read-only, refused or changed since it was saved. */
export type FrameForm = { value: unknown; readOnly: boolean; invalid: boolean; dirty: boolean }

/**
 * Where the frame asks the host to go: an address of the app, as an `a.link` action's `to` takes it, such as
 * `{ kind: 'record', resource: 'tasks', key: '42' }`, or a URL. The host checks it and builds the real link.
 */
export type FrameDestination = { to: { kind: string } & Record<string, unknown> } | { href: string }

/** A change of a record of one of the frame's declared `changes` resources: which record, and how, never its values. */
export type FrameChange = { resource: string; key: string; operation: 'create' | 'update' | 'delete' | 'undelete' }

export type FrameInit = {
  props: Record<string, unknown>
  context: FrameContext
  reads: FrameReads
  theme: FrameTheme
  size: FrameSize
  locale: string
  form?: FrameForm
  /** The WebSocket URL of each of the frame's declared sockets, by its function's name, to connect to with a ticket. */
  sockets?: Record<string, string>
}

/** What the host sends the frame. */
export type HostMessage = Envelope &
  (
    | ({ kind: 'init' } & FrameInit)
    | { kind: 'context'; context: FrameContext }
    | { kind: 'reads'; reads: FrameReads }
    | { kind: 'theme'; theme: FrameTheme }
    | { kind: 'size'; size: FrameSize }
    | { kind: 'form.reset'; value: unknown }
    | { kind: 'form.state'; readOnly: boolean; invalid: boolean; dirty: boolean }
    | { kind: 'action.done'; id: string; ok: boolean; problem?: string }
    | { kind: 'ticket.done'; id: string; ok: boolean; ticket?: string; problem?: string }
    | { kind: 'links.done'; id: string; hrefs: (string | null)[] }
    | { kind: 'file.done'; id: string; ok: boolean; content?: Blob; problem?: string }
    | { kind: 'changes'; changes: FrameChange[] }
    | { kind: 'error'; code: FrameErrorCode; about?: string }
  )

/** Why the host refused a request: a kind it does not know, or something the frame did not declare. */
export type FrameErrorCode = 'unknown-kind' | 'undeclared-action' | 'undeclared-ticket' | 'no-form' | 'bad-destination'

/** What the frame asks of the host. */
export type FrameRequest =
  | { kind: 'height'; height: number }
  | { kind: 'form.set'; value: unknown }
  | { kind: 'form.validity'; valid: boolean; message?: string }
  | { kind: 'action.run'; id: string; name: string; read?: string; key?: string }
  | ({ kind: 'navigate'; newTab: boolean } & FrameDestination)
  | { kind: 'focus'; take: boolean }
  | { kind: 'ticket'; id: string; function: string; body?: Record<string, unknown>; params?: Record<string, string> }
  // A place the host cannot read, such as an empty address, is `null` to it, as it leads nowhere
  | { kind: 'links'; id: string; destinations: (FrameDestination | null)[] }
  | { kind: 'file.read'; id: string; name: string }

/** Wraps a message in the protocol's envelope. */
export const envelope = <M extends object>(message: M): M & Envelope => ({ protobase: frameProtocol, v: frameProtocolVersion, ...message })

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether `data` is a message of this protocol and version. */
export const isProtocolMessage = (data: unknown): data is Envelope & { kind: string } =>
  isObject(data) && data.protobase === frameProtocol && data.v === frameProtocolVersion && typeof data.kind === 'string'

/** Whether `data` is the frame's `ready`, which it posts to its parent window once. */
export const isReady = (data: unknown) => isProtocolMessage(data) && data.kind === 'ready'

const text = (value: unknown, max = 200) => typeof value === 'string' && value.length > 0 && value.length <= max
const optionalText = (value: unknown) => value === undefined || text(value, 2000)
const isParams = (value: unknown) => isObject(value) && Object.entries(value).every(([name, param]) => text(name) && typeof param === 'string' && param.length <= 2000)
const isDestination = (value: unknown) => isObject(value) && ((isObject(value.to) && typeof value.to.kind === 'string') || text(value.href, 8000))

/** How many places one `links` request may ask for, so no one request keeps the host busy; the client asks for more in parts. */
export const maxLinks = 500

// The parts of each request the host reads, each checked, as the frame's code is the app's and its messages are data
const requestChecks: Record<FrameRequest['kind'], (data: Record<string, unknown>) => boolean> = {
  height: (data) => typeof data.height === 'number' && Number.isFinite(data.height) && data.height >= 0,
  'form.set': (data) => 'value' in data,
  'form.validity': (data) => typeof data.valid === 'boolean' && optionalText(data.message),
  'action.run': (data) => text(data.id) && text(data.name) && (data.read === undefined || text(data.read)) && (data.key === undefined || text(data.key, 2000)),
  navigate: (data) => typeof data.newTab === 'boolean' && isDestination(data),
  links: (data) => text(data.id) && Array.isArray(data.destinations) && data.destinations.length <= maxLinks,
  focus: (data) => typeof data.take === 'boolean',
  ticket: (data) => text(data.id) && text(data.function) && (data.body === undefined || isObject(data.body)) && (data.params === undefined || isParams(data.params)),
  'file.read': (data) => text(data.id) && text(data.name, 1000),
}

/**
 * The request a message from the frame carries, or `'unknown'` for a protocol message of a kind the host does not
 * know or with parts it cannot read, and `undefined` for anything else.
 */
export const frameRequest = (data: unknown): FrameRequest | 'unknown' | undefined => {
  if (!isProtocolMessage(data)) return
  const check = Object.hasOwn(requestChecks, data.kind) ? requestChecks[data.kind as FrameRequest['kind']] : undefined
  if (!check || !check(data)) return 'unknown'
  const { protobase: _protocol, v: _version, ...request } = data
  if (request.kind === 'links') return { ...request, destinations: (request as unknown as { destinations: unknown[] }).destinations.map((place) => (isDestination(place) ? place : null)) } as unknown as FrameRequest
  return request as unknown as FrameRequest
}
