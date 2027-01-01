import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/** A contact of the mock CRM. Its list knows two times and one id, and nothing of any product's API. */
export type Contact = { id: string; first: string; last: string; email: string; phone: string; score: number; internal: string; company: { id: string; name?: string } | null; created: string; modified: string; author: string }
export type Company = { id: string; name: string; created: string; modified: string; author: string }

/** People of the mock CRM. Its list gives them two at a time. */
const crmPeople = [{ id: 'p1', mail: 'Ada@crm.test', name: 'Ada' }, { id: 'p2', mail: 'ben@crm.test', name: 'Ben' }, { id: 'p9', mail: 'stranger@crm.test', name: 'Stranger' }, { id: 'robot', name: 'Robot' }]

/** What a real CRM was seen to do, each off until a test turns it on. */
export type Behaviour = {
  /** Times in whole seconds, so many records share one. */
  coarseTimes?: boolean
  /** Times without a zone, in UTC: `2026-01-02 03:04:05`. */
  zonelessTimes?: boolean
  /** Pages by number of rows skipped, which move when a record changes. */
  offsetPages?: boolean
  /** Deletes are in no list: the record is only gone. */
  hiddenDeletes?: boolean
  /** Lists a delete by its time alone, without the id. */
  namelessDeletes?: boolean
  /** Ends a search with an empty cursor, where others give none. */
  emptyCursor?: boolean
  /** Refuses with 429 once this many requests were taken, for `limitedFor` ms, saying so or not. */
  limitAfter?: number
  limitedFor?: number
  silentLimit?: boolean
  /** Gives at most this many rows, whatever is asked for. */
  cap?: number
  /** Answers these next requests with an error, a dropped connection or a page that is not JSON. */
  failures?: Array<500 | 'drop' | 'html'>
  /** Which requests `failures` are for; every one without it. */
  failsAt?: (request: string) => boolean
  /** Takes requests and never answers, as a host that went away. */
  silent?: boolean
  /** Its token works no more: every request gets 401. */
  tokenRevoked?: boolean
  /** Gives the first page whatever place is asked for. */
  ignoresPlace?: boolean
  /** Lists nothing, as for a token that lost its rights, with 200. */
  listsNothing?: boolean
  /** Refuses a write with 422, naming a field when `field` is given. */
  refuses?: (body: Body) => Refused | undefined
  /** Refuses a write with 403, as what its author may not do. */
  forbids?: (author: string, body: Body) => Refused | undefined
  /** Answers writes with 500: all of them, or those this names. */
  failsWrites?: boolean | ((body: Body) => boolean)
  /** Answers the next write with 409, as one made from an older version. */
  overtakes?: boolean
  /** Takes the write, then answers it with 500. */
  takesThenFails?: boolean
  /** Gives a new record an id of its own, whatever id it is sent with. */
  givesIds?: boolean
  /** Answers a new record that has this address with the one that has it already. */
  mergesByEmail?: boolean
  /** Writes phone numbers its own way. */
  tidiesPhones?: boolean
  /** Does not know the read by ids. */
  refusesIds?: boolean
  /** Has thrown this person's sign-in out. */
  signsOut?: string
}

type Body = Record<string, any>
type Refused = { field?: string; why: string }

type Kinds = { contacts: Contact; companies: Company }
type Kind = keyof Kinds
type Deleted = { id: string; deleted: string; author: string }
type Asked = Record<string, string | undefined>

const byTimeThenId = (time: string) => (a: any, b: any) => (a[time] === b[time] ? (a.id < b.id ? -1 : 1) : a[time] < b[time] ? -1 : 1)

export const startMockCrm = async (behaviour: Behaviour = {}) => {
  const records: { [K in Kind]: Map<string, Kinds[K]> } = { contacts: new Map(), companies: new Map() }
  const deleted: Record<Kind, Deleted[]> = { contacts: [], companies: [] }
  const requests: Array<{ method: string; path: string; author: string; body?: any }> = []
  let taken = 0
  let limitedUntil = 0
  let made = 0
  let clock = 0
  // An answer a test holds back, already read from the records, until it lets it go.
  let held: { reached: () => void; go: Promise<void>; when: (request: string) => boolean } | undefined

  // Never the same twice, unless times are coarse.
  const now = () => {
    clock = Math.max(clock + 1, Date.now())
    const text = new Date(behaviour.coarseTimes ? Math.floor(clock / 1000) * 1000 : clock).toISOString()
    return behaviour.zonelessTimes ? text.slice(0, 19).replace('T', ' ') : text
  }

  const create = <K extends Kind>(kind: K, values: Partial<Kinds[K]>, author = 'p9'): Kinds[K] => {
    const at = now()
    const base = kind === 'contacts' ? { first: 'F', last: 'L', email: '', phone: '', score: 1, internal: 'secret', company: null } : { name: 'Company' }
    // Ids in no order, so only a list's own order says which is newer.
    const id = values.id ?? `${((made * 7919) % 100003).toString(36).padStart(4, '0')}-${made++}`
    const record = { ...base, author, ...values, id, created: at, modified: at } as unknown as Kinds[K]
    records[kind].set(id, record)
    // One that is restored is in the list of deletes no more.
    deleted[kind] = deleted[kind].filter((one) => one.id !== id)
    return record
  }
  const update = <K extends Kind>(kind: K, id: string, values: Partial<Kinds[K]>, author = 'p9') => {
    const tidied = behaviour.tidiesPhones && 'phone' in values ? { phone: String(values.phone).replace(/[\s-]/g, '') } : {}
    return Object.assign(records[kind].get(id)!, values, tidied, { modified: now(), author })
  }
  const remove = (kind: Kind, id: string, author = 'p9') => {
    if (records[kind].delete(id)) deleted[kind].push({ id, deleted: now(), author })
  }

  const page = (kind: Kind, asked: Asked) => {
    if (behaviour.listsNothing) return []
    const newest = asked.order === 'newest'
    const time = asked.only === 'deleted' ? 'deleted' : newest ? 'created' : 'modified'
    const all: any[] = asked.only !== 'deleted' ? [...records[kind].values()] : behaviour.hiddenDeletes ? [] : deleted[kind]
    const compare = byTimeThenId(time)
    const sorted = all.toSorted(compare)
    if (newest) sorted.reverse()
    const isAfter = (row: any) => {
      if (row.id === asked.at_id) return false
      const order = compare(row, { [time]: asked.at_time, id: asked.at_id })
      return newest ? order < 0 : order > 0
    }
    const goesOn = !behaviour.ignoresPlace && !behaviour.offsetPages && asked.at_time !== undefined
    const from = behaviour.offsetPages ? Number(asked.skip ?? 0) : 0
    const size = Math.min(Number(asked.size), behaviour.cap ?? Infinity)
    return sorted.filter((row) => !goesOn || isAfter(row)).filter((row) => asked.since === undefined || row[time] >= asked.since).slice(from, from + size).map((row) => (behaviour.namelessDeletes && asked.only === 'deleted' ? { deleted: row.deleted } : row))
  }

  // The lists again as a search by POST, which pages by a cursor and gives none on its last page.
  const search = (kind: Kind, { after, ...asked }: Asked) => {
    const [at_time, at_id] = after?.split('|') ?? []
    const rows = page(kind, { ...asked, ...(behaviour.offsetPages ? { skip: after ?? '0' } : at_time && { at_time, at_id }) })
    const time = asked.only === 'deleted' ? 'deleted' : asked.order === 'newest' ? 'created' : 'modified'
    const next = behaviour.offsetPages ? String(Number(after ?? 0) + rows.length) : `${rows.at(-1)?.[time]}|${rows.at(-1)?.id}`
    return { rows, ...(rows.length === Number(asked.size) ? { next: { after: next } } : behaviour.emptyCursor && { next: { after: '' } }) }
  }

  const make = (kind: Kind, { id, ...values }: Body, author: string) => {
    const known = [...records[kind].values()].find((one) => one.id === id || (behaviour.mergesByEmail && 'email' in one && one.email === values.email))
    return known ?? create(kind, { ...values, ...(!behaviour.givesIds && { id }) }, author)
  }

  // A write as its status and what it answers.
  const write = (method: string, kind: Kind, id: string | undefined, author: string, body: Body): [number, unknown] => {
    if (behaviour.failsWrites === true || (behaviour.failsWrites && behaviour.failsWrites(body))) return [500, { error: 'oops' }]
    if (behaviour.overtakes) {
      behaviour.overtakes = false
      return [409, { error: 'changed meanwhile' }]
    }
    const forbidden = behaviour.forbids?.(author, body)
    if (forbidden) return [403, { error: forbidden.why, field: forbidden.field }]
    const refused = behaviour.refuses?.(body)
    if (refused) return [422, { error: refused.why, field: refused.field }]
    if (method !== 'POST' && !records[kind].has(id!)) return [404, { error: 'gone' }]
    const record = method === 'POST' ? make(kind, body, author) : update(kind, id!, body, author)
    return behaviour.takesThenFails ? [500, { error: 'oops' }] : [200, { record }]
  }

  const limited = () => {
    if (Date.now() < limitedUntil) return true
    if (behaviour.limitAfter === undefined || ++taken <= behaviour.limitAfter) return false
    taken = 0
    limitedUntil = Date.now() + (behaviour.limitedFor ?? 1000)
    return true
  }

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url!, 'http://mock')
    let text = ''
    for await (const chunk of request) text += chunk
    const body = text === '' ? undefined : JSON.parse(text)
    const author = String(request.headers['x-person'] ?? 'robot')
    requests.push({ method: request.method!, path: url.pathname + url.search, author, ...(body !== undefined && { body }) })
    const send = (status: number, value: string, headers: Record<string, string> = {}) => response.writeHead(status, { 'content-type': 'application/json', ...headers }).end(value)
    if (behaviour.silent) return
    if (behaviour.tokenRevoked || request.headers.authorization !== 'Bearer mock') return send(401, '{"error":"no token"}')
    if (limited()) return send(429, '{"error":"slow down"}', behaviour.silentLimit ? {} : { 'retry-after': String(Math.ceil((limitedUntil - Date.now()) / 1000)) })
    const asked = `${request.method} ${url.pathname}${url.search}`
    const failure = behaviour.failsAt?.(asked) === false ? undefined : behaviour.failures?.shift()
    if (failure === 'drop') return void request.socket.destroy()
    if (failure !== undefined) return send(failure === 500 ? 500 : 200, '<html>')
    const [, kind, action] = url.pathname.split('/') as [string, Kind, string | undefined]
    const respond = (): [number, unknown] => {
      if (behaviour.signsOut === author) return [401, { error: 'sign in again' }]
      if (kind === ('people' as Kind)) {
        const from = Number(url.searchParams.get('after') ?? 0)
        return [200, { people: crmPeople.slice(from, from + 2), ...(from + 2 < crmPeople.length && { next: String(from + 2) }) }]
      }
      if (action === 'search') return [200, search(kind, body)]
      if (request.method !== 'GET') return write(request.method!, kind, action, author, body)
      const { ids, ...asked } = Object.fromEntries(url.searchParams)
      if (ids === undefined) return [200, { rows: page(kind, asked) }]
      return behaviour.refusesIds ? [400, { error: 'unknown query' }] : [200, { rows: ids.split(',').flatMap((id) => records[kind].get(id) ?? []) }]
    }
    const [status, value] = respond()
    const written = JSON.stringify(value)
    if (held?.when(asked)) {
      const { reached, go } = held
      held = undefined
      reached()
      await go
    }
    send(status, written)
  }

  const server = createServer((request, response) => void answer(request, response))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    behaviour, records, requests, create, update, remove,
    writes: () => requests.filter((one) => one.method !== 'GET' && !one.path.endsWith('/search')),
    /** Holds the next answer `when` names, already read from the records, until `release`. */
    hold: (when: (request: string) => boolean) => {
      let release = () => {}
      let reached = () => {}
      const arrived = new Promise<void>((resolve) => (reached = resolve))
      const go = new Promise<void>((resolve) => (release = resolve))
      held = { reached, when, go }
      return { arrived, release }
    },
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    }),
  }
}

export type MockCrm = Awaited<ReturnType<typeof startMockCrm>>
