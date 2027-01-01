import { recordGrantsClient } from './record-grants'
import type { KeyValue } from '@protobase/schema'
import { recordText, type RecordAddress } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { labelEntries, listWire, photosWire, queryString, filterText, type FilterInput, type ListParams, type MapParams } from './query-string'
import { originOf, photosWithOrigin, withFileOrigin } from './file-urls'
import { createTransport, systemUrlOf, type CacheMode, type ClientOptions } from './transport'
import { fileReadUrl } from './file-read-url'
import { fetchWithProgress, type UploadProgress } from './upload-request'
import { channelsClient } from './channels'
import { relayClient } from './relay/relay-client'
import { relayLive } from './relay/relay-live'
import { relayQuery, type RelayQueryOptions } from './relay/relay-query'
import { readLiveToken } from './relay/live-token-read'
import { fetchTicket, ticketRefused } from './relay/relay-ticket'
import { sseSocket } from './relay/sse-socket'
import { bridgesClient } from './bridges'
import type { SocketLike } from './channel-connection'
import { devicesClient } from './devices'
import { consentClient } from './consent'
import { statusClient } from './status'
import { syncStatusClient, type RecordSync } from './sync-status'
import { socketTicket as socketTicketOf } from './socket-ticket'
import { strongSignInAt as strongSignInAtOf } from './strong-sign-in'
import { workflowRunTraceClient } from './workflow-trace'
import { workflowTypesClient } from './workflow-types'
import { runnerRegistrationClient } from './runner-registration'
import { notificationHistoryClient } from './notification-history'
import { recordCallsClient } from './record-calls'
import { ringsClient } from './rings'
import { callGuestsClient } from './call-guests'
import type { Aggregate, AppTexts, AggregateBatch, AggregateBatchResult, AggregateParams, BatchOp, BatchResult, CommentPage, Facet, FormChallenge, FormList, FormProof, SaveFormOptions, Histogram, HistoryChange, HistoryPage, ListPage, MapResult, MentionableUser, Meta, MetaResult, PublicForm, RecordComment, RecordOf, ResourceRef, Series, SeriesParams, SeriesPoint, Stored } from './types'

type Json = Record<string, any>

// A proxy in front of an API refuses a long URL with a 431, and the headers count too, so a longer list goes by `:search`.
const longestListQuery = 4_000

const nameOf = (resource: ResourceRef) => (typeof resource === 'string' ? resource : resource.toModel().name)

// `/api/channels` beside the API, as a WebSocket URL on the API's origin, the page's for a relative one.
// The socket URL of a path below the API's system path, which is the base URL without its last segment (`/api`), on
// `socketOrigin` when given. A relative base URL is the page's, or `socketOrigin`'s without a page.
const systemSocketUrl = (baseUrl = '/api/v1', path: string, socketOrigin?: string) => {
  const onApi = new URL(`${baseUrl.replace(/\/[^/]*$/, '')}${path}`, globalThis.location?.href ?? socketOrigin)
  const url = socketOrigin ? new URL(`${onApi.pathname}${onApi.search}`, socketOrigin) : onApi
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

// A key's path segment. A key given as text may be a composite key already encoded (`a%2Fb,2`), as a record's address
// holds it: one always has a comma, and never a `/`, `?` or `#`, so text with a comma has only those escaped.
const keySegment = (key: KeyValue | readonly KeyValue[]) => {
  if (typeof key === 'string' && key.includes(',')) return key.replace(/[/?#]/g, encodeURIComponent)
  const parts = Array.isArray(key) ? (key as readonly KeyValue[]) : [key as KeyValue]
  return parts.map((part) => encodeURIComponent(String(part))).join(',')
}

const keyPath = (resource: ResourceRef, key: KeyValue | readonly KeyValue[]) => `/${nameOf(resource)}/${keySegment(key)}`

/** Where a record's calls are read and followed. */
export const callsPath = (resource: ResourceRef, key: KeyValue | readonly KeyValue[]) => `${keyPath(resource, key)}:calls`

const toPage = <T>(body: Json, response: Response, origin: string | undefined): ListPage<T> => ({
  items: (body.items as T[]).map((item) => withFileOrigin(item, origin)),
  nextPageToken: body.next_page_token,
  totalSizeEstimate: body.total_size_estimate,
  ...(body.prev_page_token !== undefined && { prevPageToken: body.prev_page_token }),
  ...(body.total_size !== undefined && { totalSize: body.total_size }),
  ...(body.labels !== undefined && { labels: body.labels }),
  ...(body.photos !== undefined && { photos: photosWithOrigin(body.photos, origin) }),
  ...(response.headers.get('x-protobase-warning') && { warning: response.headers.get('x-protobase-warning')! }),
  ...(response.headers.get('protobase-live') && { liveToken: response.headers.get('protobase-live')! }),
})

/** The `Prefer` header of a read that asks for a live token. */
const preferLive = (live: NonNullable<ListParams['live']>) => (live === true ? 'live' : `live; every=${live.every}`)

/** How `invoke` calls a function: GET without a body, POST with one, unless `method` says otherwise. */
export type InvokeOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** Sent as JSON. */
  body?: unknown
  /** Sent as it is instead of a JSON `body`, such as a file someone picked, with its type and, for a `File`, its name as `Content-Disposition`. */
  raw?: Blob
  /** Below the function, such as `/42` for `/api/functions/<name>/42`. */
  path?: string
  query?: Record<string, string>
  headers?: Record<string, string>
  /** How the browser's HTTP cache treats the call, such as `no-store` so another user of the browser never gets the answer. */
  cache?: CacheMode
}

/** What `upload` answers: `value` is the ticket to send as the field's value in a create, update or batch write. */
export type UploadResult = {
  value: string
  /** The type is the one detected from the content. */
  file: { name: string; type: string; size: number }
  /** Values the field's processors computed for other fields; the write stores them with the file. */
  derived: Record<string, unknown>
  /** Set when the content's type differs from what the name or browser said: `photo.png` that is a JPEG. */
  corrected?: { from: string; to: string }
}

export type UploadOptions = {
  /** Reports bytes sent; uses XMLHttpRequest where there is one, since fetch reports no upload progress. */
  onProgress?: UploadProgress
  signal?: AbortSignal
}

// A comment as the API sends it, its time in snake_case.
type CommentWire = Omit<RecordComment, 'createdAt'> & { created_at: string }
const commentOf = ({ created_at, ...comment }: CommentWire): RecordComment => ({ ...comment, createdAt: created_at })

const etagOf = (response: Response) => response.headers.get('etag') ?? ''

/** A single-record response: the record without its `permissions` member, which travels beside it. */
const storedOf = async <T>(response: Response, origin: string | undefined): Promise<Stored<T>> => {
  const { permissions, ...record } = await response.json()
  return { record: withFileOrigin(record as T, origin), etag: etagOf(response), ...(permissions && { permissions }) }
}

// The records of a batch's results, each file downloading from the API's origin.
const batchResultOf = (body: Partial<BatchResult>, origin: string | undefined): BatchResult => ({
  results: (body.results ?? []).map((result) => {
    if (result.op === 'create' || result.op === 'update') return { ...result, record: withFileOrigin(result.record, origin) }
    if (result.op === 'reorder' || result.op === 'move') return { ...result, records: result.records.map((entry) => ({ ...entry, record: withFileOrigin(entry.record, origin) })) }
    return result
  }),
})

/**
 * The client of one API. With an absolute `baseUrl`, the URL of each file in a record it answers is absolute too, on
 * that API's origin; with a path, it stays the path the API answers.
 */
export const createClient = (options: ClientOptions = {}) => {
  const send = createTransport(options)
  const origin = originOf(options.baseUrl)

  /** Same as `list`, with the parameters in a JSON body, for long filters. */
  const search = async <R extends ResourceRef>(resource: R, params?: ListParams) => {
    const wire = listWire(params)
    const response = await send({
      method: 'POST',
      path: `/${nameOf(resource)}:search`,
      body: { ...wire, fields: params?.fields, labels: labelEntries(params?.labels) },
      ...(params?.live && { headers: { prefer: preferLive(params.live) } }),
    })
    return toPage<RecordOf<R>>(await response.json(), response, origin)
  }

  const list = async <R extends ResourceRef>(resource: R, params?: ListParams) => {
    const query = queryString(listWire(params))
    if (query.length > longestListQuery) return search(resource, params)
    const response = await send({ method: 'GET', path: `/${nameOf(resource)}`, query, ...(params?.live && { headers: { prefer: preferLive(params.live) }, cache: 'no-store' as const }) })
    return toPage<RecordOf<R>>(await response.json(), response, origin)
  }

  const get = async <R extends ResourceRef>(resource: R, key: KeyValue | readonly KeyValue[]): Promise<Stored<RecordOf<R>>> => {
    return storedOf(await send({ method: 'GET', path: keyPath(resource, key) }), origin)
  }

  const create = async <R extends ResourceRef>(resource: R, body: Partial<RecordOf<R>>): Promise<Stored<RecordOf<R>> & { location: string }> => {
    const response = await send({ method: 'POST', path: `/${nameOf(resource)}`, body })
    return { record: withFileOrigin(await response.json(), origin), etag: etagOf(response), location: response.headers.get('location') ?? '' }
  }

  /** `etag` is what `get` returned; a stale one rejects with `PreconditionFailedError`. */
  const update = async <R extends ResourceRef>(
    resource: R,
    key: KeyValue | readonly KeyValue[],
    patch: Partial<RecordOf<R>>,
    etag: string,
  ): Promise<Stored<RecordOf<R>>> => {
    return storedOf(await send({ method: 'PATCH', path: keyPath(resource, key), body: patch, headers: { 'if-match': etag } }), origin)
  }

  /** `etag` is the version the user saw (`*` for any); a stale one rejects with `PreconditionFailedError`. */
  const remove = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], { etag }: { etag?: string } = {}) => {
    await send({ method: 'DELETE', path: keyPath(resource, key), headers: etag ? { 'if-match': etag } : undefined })
  }

  /** AIP-164: brings a soft-deleted record back. A record that is not deleted answers 409. */
  const undelete = async <R extends ResourceRef>(resource: R, key: KeyValue | readonly KeyValue[]): Promise<Stored<RecordOf<R>>> => {
    const response = await send({ method: 'POST', path: `${keyPath(resource, key)}:undelete` })
    return { record: withFileOrigin(await response.json(), origin), etag: etagOf(response) }
  }

  /** The value of a sensitive field of one record, which the record itself never carries. The server audits every call. */
  const reveal = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], field: string): Promise<unknown> => {
    const response = await send({ method: 'POST', path: `${keyPath(resource, key)}:reveal`, body: { field } })
    return ((await response.json()) as { value: unknown }).value
  }

  /**
   * Runs the record's AI action `action` (`a.ai`): the model writes the action's field from its prompt, as the caller.
   * Resolves to the record as written; a record changed while the model answered rejects with `PreconditionFailedError`.
   */
  const generate = async <R extends ResourceRef>(resource: R, key: KeyValue | readonly KeyValue[], action: string): Promise<Stored<RecordOf<R>>> =>
    storedOf(await send({ method: 'POST', path: `${keyPath(resource, key)}:generate`, body: { action } }), origin)

  /**
   * Runs the record's create action `action` (`a.create`) with the answers to its `inputs`: the server fills the action's
   * values from the record and makes a record of the action's resource as the caller. Resolves to the record it made.
   */
  /**
   * Runs the record's update action `action` (`a.update`) with the answers to its `inputs`, on the version `etag` names
   * (`*` for any): the server writes the action's `set` as the caller, `{{@now}}` as the moment it runs. Resolves to the
   * record as written; a stale `etag` rejects with `PreconditionFailedError`.
   */
  const updateFrom = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], action: string, inputs: Record<string, unknown>, etag: string): Promise<Stored<Record<string, unknown>>> =>
    storedOf(await send({ method: 'POST', path: `${keyPath(resource, key)}:update`, body: { action, inputs }, headers: { 'if-match': etag } }), origin)

  const createFrom = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], action: string, inputs: Record<string, unknown> = {}): Promise<Stored<Record<string, unknown>>> =>
    storedOf(await send({ method: 'POST', path: `${keyPath(resource, key)}:create`, body: { action, inputs } }), origin)

  /** A page of a record's changes, newest first, for a resource with `.history()`; `pageToken` is the previous page's `nextPageToken`. `transaction` gives only the change that transaction made. */
  const history = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], { pageSize, pageToken, transaction }: { pageSize?: number; pageToken?: string; transaction?: string } = {}): Promise<HistoryPage> => {
    const query = queryString({ page_size: pageSize, page_token: pageToken || undefined, transaction })
    const body = (await (await send({ method: 'GET', path: `${keyPath(resource, key)}:history`, query })).json()) as { items: Array<Omit<HistoryChange, 'databaseRole'> & { database_role: string | null }>; next_page_token: string }
    return { items: body.items.map(({ database_role, ...change }) => ({ ...change, databaseRole: database_role })), nextPageToken: body.next_page_token }
  }

  /** A record's changes made here that the system it is synced with does not have yet, for a resource with `.sync()`. */
  const recordSync = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[]): Promise<RecordSync> =>
    (await send({ method: 'GET', path: `${keyPath(resource, key)}:sync` })).json() as Promise<RecordSync>

  /** Chooses, by field, whose value of a change that waits for a person stays: `ours` is sent again, `theirs` replaces it here. `ignore` hides those fields' changes from whoever made them. */
  const settle = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], { keep = {}, ignore = [] }: { keep?: Record<string, 'ours' | 'theirs'>; ignore?: readonly string[] }): Promise<RecordSync> =>
    (await send({ method: 'POST', path: `${keyPath(resource, key)}:settle`, body: { keep, ignore } })).json() as Promise<RecordSync>

  /** A page of a record's comments, newest first, for a resource with `.comments()`; `pageToken` is the previous page's `nextPageToken`. */
  const comments = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], { pageSize, pageToken }: { pageSize?: number; pageToken?: string } = {}): Promise<CommentPage> => {
    const query = queryString({ page_size: pageSize, page_token: pageToken || undefined })
    const body = (await (await send({ method: 'GET', path: `${keyPath(resource, key)}:comments`, query })).json()) as { items: CommentWire[]; next_page_token: string }
    return { items: body.items.map(commentOf), nextPageToken: body.next_page_token }
  }

  /** Adds the caller's comment to a record, mentioning the users `mentions` names, who are emailed a link to it. */
  const comment = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], { body, mentions = [] }: { body: string; mentions?: string[] }): Promise<RecordComment> =>
    commentOf((await (await send({ method: 'POST', path: `${keyPath(resource, key)}:comments`, body: { body, mentions } })).json()) as CommentWire)

  /** The users a comment on a record may mention whose name contains `query`, at most 8, by name. */
  const mentionable = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], query: string): Promise<MentionableUser[]> => {
    const body = (await (await send({ method: 'GET', path: `${keyPath(resource, key)}:mentionable`, query: queryString({ q: query }) })).json()) as { items: MentionableUser[] }
    return body.items
  }

  /** Applies several writes atomically (`POST /api/v1:batchWrite`), for example a record and its lines on Save. */
  const batchWrite = async (ops: BatchOp[]): Promise<BatchResult> => {
    const keyText = (key: unknown) => (typeof key === 'object' && key !== null && '$ref' in key ? key : encodeKey(key as KeyValue | readonly KeyValue[]))
    const wireOps = ops.map((operation) => ({
      ...operation,
      resource: nameOf(operation.resource),
      ...('key' in operation && { key: keyText(operation.key) }),
      ...(operation.op === 'reorder' && { keys: operation.keys.map(keyText) }),
      ...(operation.op === 'move' && { after: operation.after && keyText(operation.after), ...(operation.before !== undefined && { before: operation.before && keyText(operation.before) }) }),
    }))
    const response = await send({ method: 'POST', path: ':batchWrite', body: { ops: wireOps } })
    return batchResultOf((await response.json()) as Partial<BatchResult>, origin)
  }

  /** `label` names a relation's values by that field of the records they point at, as a list's `labels` does. */
  const facets = async (resource: ResourceRef, field: string, o: { filter?: FilterInput; limit?: number; label?: string } = {}) => {
    const response = await send({
      method: 'GET',
      path: `/${nameOf(resource)}:facets`,
      query: queryString({ field, filter: filterText(o.filter) || undefined, limit: o.limit, label: o.label }),
    })
    return ((await response.json()) as { facets: Facet[] }).facets
  }

  /** Totals per value of a field, or per bucket of a date field (`:aggregate`). */
  const aggregate = async (resource: ResourceRef, params: AggregateParams): Promise<Aggregate> => {
    const response = await send({
      method: 'GET',
      path: `/${nameOf(resource)}:aggregate`,
      query: queryString({
        group_by: params.groupBy,
        filter: filterText(params.filter) || undefined,
        sum: params.sum,
        average: params.average,
        maximum: params.maximum,
        limit: params.limit,
        label: params.label,
        granularity: params.granularity,
        range: params.range,
        from: params.from,
        to: params.to,
        time_zone: params.timeZone,
        split_by: params.splitBy,
        split_limit: params.splitLimit,
        split_label: params.splitLabel,
      }),
    })
    const body = await response.json()
    return {
      groupBy: body.group_by,
      granularity: body.granularity,
      timeZone: body.time_zone,
      groups: body.groups,
      ...(body.split_by !== undefined && { splitBy: body.split_by, splits: body.splits }),
    }
  }

  const series = async (resource: ResourceRef, params: SeriesParams & { filter?: FilterInput }): Promise<Series> => {
    const response = await send({
      method: 'GET',
      path: `/${nameOf(resource)}:series`,
      query: queryString({
        field: params.field,
        range: params.range,
        from: params.from,
        to: params.to,
        granularity: params.granularity,
        time_zone: params.timeZone,
        filter: filterText(params.filter) || undefined,
      }),
    })
    const body = await response.json()
    return { field: body.field, granularity: body.granularity, timeZone: body.time_zone, points: body.points }
  }

  const histogram = async (resource: ResourceRef, field: string, o: { filter?: FilterInput; buckets?: number } = {}): Promise<Histogram> => {
    const response = await send({
      method: 'GET',
      path: `/${nameOf(resource)}:histogram`,
      query: queryString({ field, buckets: o.buckets, filter: filterText(o.filter) || undefined }),
    })
    return response.json()
  }

  /** Several `facets`, `histogram` and `series` reads in one request (`:batchAggregates`); reads with the same filter share their scans. */
  const batchAggregates = async (resource: ResourceRef, batch: AggregateBatch): Promise<AggregateBatchResult> => {
    const response = await send({
      method: 'POST',
      path: `/${nameOf(resource)}:batchAggregates`,
      body: {
        facets: (batch.facets ?? []).map((facet) => ({ ...facet, filter: filterText(facet.filter) || undefined })),
        histograms: (batch.histograms ?? []).map((histogram) => ({ ...histogram, filter: filterText(histogram.filter) || undefined })),
        series: (batch.series ?? []).map(({ timeZone, filter, ...params }) => ({ ...params, time_zone: timeZone, filter: filterText(filter) || undefined })),
      },
    })
    const body = await response.json()
    return {
      facets: body.facets.map((facet: { facets: Facet[] }) => facet.facets),
      histograms: body.histograms,
      series: body.series.map((one: { field: string; granularity: string; time_zone: string; points: SeriesPoint[] }) => ({ field: one.field, granularity: one.granularity, timeZone: one.time_zone, points: one.points })),
    }
  }

  /**
   * The records in a map's view, its bounding box being part of `filter`: the records themselves when few match or the
   * map is close, else buckets of them on a grid sized for `zoom`.
   */
  const map = async <R extends ResourceRef>(resource: R, params: MapParams): Promise<MapResult<RecordOf<R>>> => {
    const response = await send({
      method: 'GET',
      path: `/${nameOf(resource)}:map`,
      query: queryString({
        latitude: params.latitude,
        longitude: params.longitude,
        zoom: params.zoom,
        filter: filterText(params.filter) || undefined,
        order_by: params.orderBy,
        fields: params.fields?.join(','),
        labels: labelEntries(params.labels)?.join(','),
        ...photosWire(params.photos),
      }),
    })
    const body = await response.json()
    return {
      items: (body.items as RecordOf<R>[]).map((item) => withFileOrigin(item, origin)),
      buckets: body.buckets,
      totalSize: body.total_size,
      ...(body.labels !== undefined && { labels: body.labels }),
      ...(body.photos !== undefined && { photos: photosWithOrigin(body.photos, origin) }),
    }
  }

  /** The page that starts at row `position` of a sort (scrollbar jumps), with the tokens of its own neighbours. Past the end it is empty. */
  const seek = async <R extends ResourceRef>(resource: R, params: ListParams & { position: number }) => {
    const response = await send({ method: 'GET', path: `/${nameOf(resource)}:seek`, query: queryString({ ...listWire(params), position: params.position }) })
    return toPage<RecordOf<R>>(await response.json(), response, origin)
  }

  /** Pass the `etag` of the last result to get `{ status: 'unchanged' }` on a `304`; `signal` gives up waiting. */
  const meta = async (etag?: string, { signal }: { signal?: AbortSignal } = {}): Promise<MetaResult> => {
    const response = await send({ method: 'GET', path: '/meta', system: true, headers: etag ? { 'if-none-match': etag } : undefined, accept: [304], ...(signal && { signal }) })
    if (response.status === 304) return { status: 'unchanged' }
    return { status: 'modified', meta: (await response.json()) as Meta, etag: etagOf(response) }
  }

  /**
   * Calls one of the app's API functions, `/api/functions/<name>`, with the user's token. Resolves to its answer: parsed
   * JSON, text for `text/*` or no content type, a `Blob` of any other type (a PDF, an image), or `undefined` for a 204.
   * A problem rejects as from any other call.
   */
  const invoke = async <T = unknown>(name: string, { method, body, raw, path = '', query, headers, cache }: InvokeOptions = {}): Promise<T> => {
    const fileName = raw && 'name' in raw && typeof raw.name === 'string' ? raw.name : undefined
    const rawHeaders = raw && { ...(raw.type && { 'content-type': raw.type }), ...(fileName && { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}` }) }
    const response = await send({
      method: method ?? (body === undefined && raw === undefined ? 'GET' : 'POST'),
      path: `/functions/${encodeURIComponent(name)}${path}`,
      query: query ? `?${new URLSearchParams(query)}` : '',
      body,
      ...(raw && { raw }),
      headers: { ...rawHeaders, ...headers },
      system: true,
      ...(cache && { cache }),
    })
    if (response.status === 204) return undefined as T
    const type = response.headers.get('content-type')
    if (type?.includes('json')) return response.json() as Promise<T>
    if (!type || type.startsWith('text/')) return response.text() as Promise<T>
    return response.blob() as Promise<T>
  }

  /**
   * Uploads a file for a file field (`POST /{resource}:upload`). Send `value` of the result as the field's value in a
   * create, update or batch write within 24 hours; the server detects the type and refuses one the field does not take.
   */
  const upload = async (resource: ResourceRef, field: string, file: Blob, options: UploadOptions = {}): Promise<UploadResult> =>
    sendFile({ path: `/${nameOf(resource)}:upload` }, { field }, file, options)

  const sendFile = async (to: { path: string; system?: true }, query: Record<string, string>, file: Blob, { onProgress, signal }: UploadOptions) => {
    const name = 'name' in file && typeof file.name === 'string' ? file.name : undefined
    const progress = onProgress && typeof XMLHttpRequest !== 'undefined' ? fetchWithProgress(onProgress) : undefined
    const response = await send({
      method: 'POST',
      ...to,
      query: `?${new URLSearchParams({ ...query, ...(name !== undefined && { name }) })}`,
      raw: file,
      headers: { 'content-type': file.type || 'application/octet-stream' },
      ...(progress && { via: progress }),
      ...(signal && { signal }),
    })
    const result = (await response.json()) as UploadResult
    onProgress?.(file.size, file.size)
    return result
  }

  // Public forms live beside the API and need no token: anyone may send one.
  const aboutQuery = (about?: RecordAddress) => (about ? `?${new URLSearchParams({ about: recordText(about) })}` : '')
  const formPath = (name: string) => `/forms/${encodeURIComponent(name)}`

  const submissionQuery = (key: string) => `?${new URLSearchParams({ submission: key })}`

  /**
   * The public form `name` (`GET /api/forms/<name>`): its fields as `/meta` would give them, its title and thanks text.
   * With the key of a filled-in form as `submission`, that one, with its answers, for who may change it.
   */
  const form = async (name: string, about?: RecordAddress, submission?: string): Promise<PublicForm> => {
    const query = submission === undefined ? aboutQuery(about) : submissionQuery(submission)
    const found = (await (await send({ method: 'GET', path: formPath(name), query, system: true })).json()) as PublicForm
    return { ...found, ...(found.submission && { submission: { ...found.submission, answers: withFileOrigin(found.submission.answers, origin) } }) }
  }

  /** The forms the person signed in may fill in (`GET /api/forms`): those about the record `about`, or those about none. */
  const forms = async (about?: RecordAddress): Promise<FormList> => (await send({ method: 'GET', path: '/forms', query: aboutQuery(about), system: true })).json()

  /** A fresh bot check for the public form `name`, to solve with `altcha-lib`'s `solveChallenge` before sending it. */
  const formChallenge = async (name: string): Promise<FormChallenge> => (await send({ method: 'GET', path: `${formPath(name)}:challenge`, system: true })).json()

  /**
   * Sends the form `name`: creates its record from `values`, with the solved bot check of a public form and the version
   * the form gave, if any. Rejects with `ApiError` as a create does, a refused check as `bot-check-failed` and too many
   * submissions as `too-many-submissions`.
   */
  const submitForm = async (name: string, values: Record<string, unknown>, proof?: FormProof, version?: string, about?: RecordAddress): Promise<void> => {
    await send({ method: 'POST', path: formPath(name), body: { values, proof, version, ...(about && { about: recordText(about) }) }, system: true })
  }

  /**
   * Saves the form `name` for the person signed in: unfinished with `draft`, which answers with the key to open it
   * again, or sent. With a `submission` it changes that filled-in form, which takes all its answers again: a file it
   * keeps is sent as its `uri`. Rejects as `submitForm` does, and with a `412` when it was changed since it was opened.
   */
  const saveForm = async (name: string, values: Record<string, unknown>, { draft, version, about, submission }: SaveFormOptions): Promise<string | undefined> => {
    const response = await send({
      method: 'POST',
      path: formPath(name),
      ...(submission && { query: submissionQuery(submission.key), headers: { 'if-match': submission.etag } }),
      body: { values, draft, version, ...(about && !submission && { about: recordText(about) }) },
      system: true,
    })
    return response.status === 204 ? undefined : ((await response.json()) as { submission: string }).submission
  }

  /**
   * Uploads a file for the question `field` of the form `name`, one for people who sign in, as `upload` does for a file
   * field: send `value` of the result as the answer, with the same `version` and `about`. For a
   * form opened again, give the key of its `submission` in their place.
   */
  const uploadToForm = async (name: string, field: string, file: Blob, { version, about, submission, ...options }: UploadOptions & { version?: string; about?: RecordAddress; submission?: string } = {}): Promise<UploadResult> =>
    sendFile({ path: `${formPath(name)}:upload`, system: true }, { field, ...(submission !== undefined ? { submission } : { ...(version !== undefined && { version }), ...(about && { about: recordText(about) }) }) }, file, options)

  /**
   * The channel of a record (`/api/channels`): who else is on it and what they track (presence), and the events they
   * send (broadcasts), for whoever may read the record. Every channel of the client shares one socket.
   */
  const openSocket = options.webSocket ?? ((url: string, protocols: string[]) => new WebSocket(url, protocols) as unknown as SocketLike)
  const { channel } = channelsClient({
    url: () => systemSocketUrl(options.baseUrl, '/channels', options.socketOrigin),
    ...(options.token && { token: () => options.token!({ refresh: false }) }),
    socket: openSocket,
    retryDelay: (attempt) => Math.min(30_000, 1000 * 2 ** attempt),
  })

  /**
   * The app's realtime relay (`realtime.relay`): change notices of the channels the person is in, the events clients
   * send each other, what the page views and whether its person is at it, all on one socket (see `relayClient`).
   */
  const relaySocket = relayClient({
    ticket: () => fetchTicket(send, options.baseUrl, options.socketOrigin),
    socket: (url) => openSocket(url, []),
    events: (url) => sseSocket(url, options.fetch ?? ((input, init) => fetch(input, init))),
    retryDelay: (attempt) => Math.min(30_000, 1000 * 2 ** attempt),
    final: ticketRefused,
  })
  /** `relay.live`: the changes of the `.live()` resources it names, over live queries on the relay's socket (see `relayLive`). */
  const relay = {
    ...relaySocket,
    live: relayLive({ relay: relaySocket, token: (resource) => readLiveToken(send, resource) }),
    /** Follows one list query read with `live: true` on its own live topic, by the rows that change (see `relayQuery`). */
    query: (options: Omit<RelayQueryOptions, 'relay'>) => relayQuery({ relay: relaySocket, ...options }),
  }

  /** The app's TCP bridges, to services only its server reaches, over a WebSocket each (see `bridgesClient`). */
  const bridges = bridgesClient({ send, socketUrl: (path) => systemSocketUrl(options.baseUrl, path, options.socketOrigin), socket: openSocket })

  /** The signed-in user's own devices, where they receive push (see `devicesClient`). */
  const devices = devicesClient(send)

  /** The signed-in user's own notification history, their inbox (see `notificationHistoryClient`). */
  const notifications = notificationHistoryClient(send)

  /** A record's calls, live with `watchCalls`, for whoever may read the record (see `recordCallsClient`). */
  const { calls, watchCalls } = recordCallsClient(send, callsPath)

  /** People's own status, and that of those who share an organization with the signed-in person (see `statusClient`). */
  const status = statusClient(send)

  /** A ticket that opens one function's socket as the person, for a frame (see `socketTicket`). */
  const socketTicket = socketTicketOf(send)

  /** When the person's own sign-in last proved a passkey or a second step (see `strongSignInAt`). */
  const strongSignInAt = strongSignInAtOf(send)

  /** People's consent choices: the signed-in person's latest, and recording one (see `consentClient`). */
  const consent = consentClient(send)

  /** The app's workflow trigger and step types, each with its input's JSON Schema (see `workflowTypesClient`). */
  const workflowTypes = workflowTypesClient(send)

  /** A workflow run's trace, the steps it ran with their input, output and logs (see `workflowRunTraceClient`). */
  const workflowRunTrace = workflowRunTraceClient(send)

  /** A runner's new one-time registration token, with the command that installs it (see `runnerRegistrationClient`). */
  const runnerRegistration = runnerRegistrationClient(send)

  /** The calls that ring the signed-in user, and declining one (see `ringsClient`). */
  const rings = ringsClient(send)

  /** Whether the calls of the organization the signed-in user works in take guests (see `callGuestsClient`). */
  const callGuests = callGuestsClient(send)

  /** The socket URL of one of the app's API functions, `/api/functions/<name>`, with `query`, such as for `joinCall`. */
  const functionSocketUrl = (name: string, query?: Record<string, string>) => systemSocketUrl(options.baseUrl, `/functions/${encodeURIComponent(name)}${query ? `?${new URLSearchParams(query)}` : ''}`, options.socketOrigin)

  /** Where a page reads the bytes of a file of `resource` with `fetch`, from this API's own origin (see `fileReadUrl`). */
  const readUrl = (_resource: ResourceRef, file: { uri: string; url: string }) => fileReadUrl(file, systemUrlOf(options.baseUrl))

  /** The file of a record's document (`document()`), such as an invoice's PDF, read as the signed-in user; a link to its address sends no token. */
  const document = async (resource: ResourceRef, key: KeyValue | readonly KeyValue[], name: string, { signal }: { signal?: AbortSignal } = {}) =>
    (await send({ method: 'GET', path: `${keyPath(resource, key)}/${encodeURIComponent(name)}`, cache: 'no-store', ...(signal && { signal }) })).blob()

  return { recordGrants: recordGrantsClient(send), list, search, get, create, update, remove, undelete, generate, createFrom, updateFrom, reveal, history, comments, comment, mentionable, recordSync, settle, syncStatus: syncStatusClient(send), batchWrite, facets, aggregate, series, histogram, batchAggregates, map, seek, meta, invoke, upload, form, forms, formChallenge, submitForm, saveForm, uploadToForm, channel, relay, bridges, devices, notifications, status, consent, strongSignInAt, socketTicket, calls, watchCalls, rings, callGuests, workflowTypes, workflowRunTrace, runnerRegistration, functionSocketUrl, fileReadUrl: readUrl, document }
}

export type Client = ReturnType<typeof createClient>
