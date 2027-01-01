import type { DialogModel, LayoutNode, PageModel, ReadPlan, ShellRead } from '@protobase/layout'
import type { ActionModel, BottomBarModel, FormAccess, InferRecord, ReaderValues, RecordAddress, ResourceModel, SignInViewModel, UserMenuModel, ViewModel } from '@protobase/schema'
import type { FilterInput } from './query-string'

/** A resource by name, or the builder from `resource(...)`, which carries its record type. */
export type ResourceRef = string | { readonly $fields: unknown; toModel(): ResourceModel }

/** Records as they travel: dates are ISO text, 64-bit integers and decimals are strings. */
export type RecordOf<R extends ResourceRef> = R extends { readonly $fields: unknown }
  ? InferRecord<R>
  : Record<string, unknown>

/** Per relation, the names of the records it points at, by key as text; a record without one is absent. */
export type RelatedLabels = Record<string, Record<string, string>>

/** Per record, by key as text, the files of its first photos in their order; a record without any is absent. */
export type RecordPhotos = Record<string, StoredFile[]>

/** One change of a record, as `history` reads it: only the fields the caller may read. */
export type HistoryChange = {
  id: string
  /** When its transaction started, ISO 8601. */
  at: string
  operation: 'create' | 'update' | 'delete' | 'undelete'
  /** The fields an update changed, sensitive ones included; none for a create or delete. */
  changed: string[]
  /** The fields before and after, without sensitive and file fields; none before a create, or after a delete. */
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  /** Who made it through the API, with their name when the server knows it; `null` for a write from elsewhere. */
  actor: { id: string; name?: string } | null
  /** What wrote for them, such as `sync:crm` for a change they made in a system the resource is synced with. */
  via?: string
  /** The database role that wrote; `null` when unknown. */
  databaseRole: string | null
}

/** A record a form is filled in about, with what to call it. */
export type FormAbout = RecordAddress & { label: string }

/** The forms someone may fill in, as `/-/forms` lists them, and the record they are about. */
export type FormList = { about?: FormAbout; forms: Array<{ name: string; title: string; draft?: FormDraft }> }

/** One the person saved unfinished: the key of its record, and when it was last saved, in ISO 8601. */
export type FormDraft = { key: string; savedAt: string }

/** A filled-in form as its page opens it again. */
export type FormSubmission = {
  /** The key of the record it is. */
  key: string
  /** The version of that record, which saving it again names. */
  etag: string
  /** Whether it was saved unfinished; else it was sent. */
  draft: boolean
  /** The records it is about, when there are several; `about` of the form is the first. */
  about?: FormAbout[]
  /** Its answers, by question, each as a record's field gives it. */
  answers: Record<string, unknown>
}

/** What `saveForm` saves: the form as it was opened, and whether it stays unfinished. */
export type SaveFormOptions = {
  /** Keeps it unfinished, to go on with later; else it is sent. */
  draft: boolean
  /** The version the form gave, if any. */
  version?: string
  /** The record it is filled in about. */
  about?: RecordAddress
  /** The filled-in form it changes; a new one when omitted. */
  submission?: Pick<FormSubmission, 'key' | 'etag'>
}

/** A form as `/-/forms/<name>` draws it: its fields as `/meta` would give them, with their hints, how they are laid out, and no more. */
export type PublicForm = {
  name: string
  /** Who fills it in: anyone, with a bot check, or people who sign in. */
  access: FormAccess
  /** The record it is filled in about, when its address names one. */
  about?: FormAbout
  /** Whether the person signed in may save it unfinished. */
  drafts?: boolean
  /** The filled-in form it opens again, when its address names one. */
  submission?: FormSubmission
  /** Its answers are kept by question, so one that does not show is left out. Else they are a record's fields, which a hidden one sends empty. */
  answersByQuestion?: boolean
  /** Which version of the form this is, sent back with the answers, of a form that has versions. */
  version?: string
  /** The page's heading, when the form gives one; else the view's singular name. */
  title?: string
  /** The fields to fill in, in order. */
  fields: string[]
  /** What the page shows once the form is sent. */
  thanks: string
  /** The resource restricted to the form's fields (and its key). */
  resource: ResourceModel
  /** The view's names, the form fields' hints and, as its `createPage`, the form as a tree of layout blocks. */
  view: ViewModel
  /** With the app's translations: the visitor's language of them and the messages the form's tree names. */
  texts?: { locale: string; messages: Record<string, string> }
}

/** A public form's bot check as the server hands it out: an ALTCHA proof-of-work challenge, solved with `altcha-lib`. */
export type FormChallenge = {
  parameters: {
    algorithm: string
    nonce: string
    salt: string
    cost: number
    keyLength: number
    keyPrefix: string
    keySignature?: string
    expiresAt?: number
    data?: Record<string, string | number | boolean | null>
  }
  signature?: string
}

/** A solved bot check, sent with the form: the challenge as it came, and the solver's answer. */
export type FormProof = { challenge: FormChallenge; solution: { counter: number; derivedKey: string } }

/** Someone a comment names: its author or a person it mentions, with their name when the server knows it. */
export type CommentPerson = { id: string; name?: string }

/** One comment on a record, as `comments` reads it. */
export type RecordComment = {
  id: string
  /** When it was written, ISO 8601. */
  createdAt: string
  /** Plain text, as written. */
  body: string
  author: CommentPerson
  /** The users it mentions, each once. */
  mentions: CommentPerson[]
}

/** A page of a record's comments, newest first. */
export type CommentPage = {
  items: RecordComment[]
  /** `""` on the last page. */
  nextPageToken: string
}

/** Someone a comment on a record may mention: a user who may read the record. */
export type MentionableUser = { id: string; name: string }

/** A page of a record's history, newest first. */
export type HistoryPage = {
  items: HistoryChange[]
  /** `""` on the last page. */
  nextPageToken: string
}

export type ListPage<T> = {
  items: T[]
  /** `""` on the last page. */
  nextPageToken: string
  /** Only from `seek`; `""` on the first page. */
  prevPageToken?: string
  totalSizeEstimate: number
  /** Only with `count: 'exact'`, and when at most 10,000 records match; `totalSizeEstimate` stands above that. */
  totalSize?: number
  /** Only with `labels`: per relation, the names of the records it points at, by key as text. */
  labels?: RelatedLabels
  /** Only with `photos`: each record's first photos, by key as text. */
  photos?: RecordPhotos
  /** Only with `live`, for a live resource: the read's live token, which `relay.query` follows the read's rows with. */
  liveToken?: string
  /** `X-Protobase-Warning`, for example a scan-guard notice. */
  warning?: string
}

/** `label`: with the `label` option, the name of the record a relation's value points at, when the caller may read it. */
export type Facet = { value: string | number | boolean | null; count: number; label?: string }

export type SeriesPoint = { bucket: string; count: number }

export type Series = { field: string; granularity: string; timeZone: string; points: SeriesPoint[] }

export type SeriesParams = {
  field: string
  range?: '1h' | '24h' | '7d' | '30d' | '90d' | '1y' | 'all'
  from?: string
  to?: string
  granularity?: 'minute' | '5_minutes' | '15_minutes' | 'hour' | 'day' | 'week' | 'month'
  timeZone?: string
}

export type AggregateParams = {
  /** A filterable field: its values make the groups, or for a date or timestamp field its buckets. */
  groupBy: string
  filter?: FilterInput
  /** A numeric field to add up per group. */
  sum?: string
  /** A numeric field to average per group, instead of `sum`. */
  average?: string
  /** A numeric field whose largest value per group it reads, instead of `sum`. */
  maximum?: string
  /** Value groups only: the most to return, default 100. */
  limit?: number
  /** Value groups only: for a relation, the field of the related record that names each group. */
  label?: string
  /** Date groups only. */
  granularity?: 'minute' | '5_minutes' | '15_minutes' | 'hour' | 'day' | 'week' | 'month' | 'year'
  range?: '1h' | '24h' | '7d' | '30d' | '90d' | '1y' | 'all'
  from?: string
  to?: string
  timeZone?: string
  /** Date groups only: a filterable field of values that splits each bucket into parts, the largest `splitLimit` values. */
  splitBy?: string
  /** Date groups only, with `splitBy`: the most values to keep, default 8, at most 100. */
  splitLimit?: number
  /** Date groups only, with `splitBy`: for a relation, the field of the related record that names each value. */
  splitLabel?: string
}

/** One group: its value (a date group's bucket in local ISO time), how many records it holds and its sum, average or maximum. */
export type AggregateGroup = {
  value: string | number | boolean | null
  label?: string
  count: number
  sum?: number | null
  average?: number | null
  maximum?: number | null
  /** With `splitBy`: the kept split values that have records in this date group, largest first. */
  splits?: AggregateSplitTotal[]
}

/** What one split value holds of a date group. */
export type AggregateSplitTotal = { value: AggregateGroup['value']; count: number; sum?: number | null; average?: number | null; maximum?: number | null }

export type Aggregate = {
  groupBy: string
  granularity?: string
  timeZone?: string
  groups: AggregateGroup[]
  /** With `splitBy`: the field and its kept values, largest over the range first. */
  splitBy?: string
  splits?: Array<{ value: AggregateGroup['value']; label?: string }>
}

export type HistogramBucket = { from: number; to: number; count: number }

export type Histogram = { min: number | null; max: number | null; buckets: HistogramBucket[] }

/** Several facet, histogram and series reads of one resource, sent as one `:batchAggregates` request. */
export type AggregateBatch = {
  facets?: Array<{ field: string; filter?: FilterInput; limit?: number; label?: string }>
  histograms?: Array<{ field: string; filter?: FilterInput; buckets?: number }>
  series?: Array<SeriesParams & { filter?: FilterInput }>
}

/** The answers to an `AggregateBatch` in its order, each as `facets`, `histogram` and `series` return it. */
export type AggregateBatchResult = { facets: Facet[][]; histograms: Histogram[]; series: Series[] }

/** The corners around some records, in decimal degrees. */
export type MapBounds = { south: number; west: number; north: number; east: number }

/** The records in one cell of a map's grid: how many, their mean position, and the bounds around them. */
export type MapBucket = { count: number; latitude: number; longitude: number; bounds: MapBounds }

/** The records `map` answers, or buckets of them when many match, never both; `totalSize` counts the matches. */
export type MapResult<T> = { items: T[]; buckets: MapBucket[]; totalSize: number; labels?: RelatedLabels; photos?: RecordPhotos }

/** What the signed-in user may do with a resource; `conditional` operations are decided per record by the server. */
export type ResourcePermissions = { read?: boolean; create: boolean; update: boolean; delete: boolean; conditional: Array<'create' | 'update' | 'delete'> }

/**
 * What can keep a resource's records from being deleted: the relations whose records point at them, which the caller
 * lists filtered by the record's key, and `unseen` when a foreign key points at them from records they cannot list that way.
 */
export type DeleteBlockers = { pointing: Array<{ resource: string; field: string }>; unseen?: true }

/**
 * `deleteBlockers`: by resource the caller may delete, what can keep its records from being deleted.
 * `maxBatchOperations`: with `deleteBlockers`, how many operations one batch write takes.
 * `assistant`: the assistant backend, for a caller with the `admin` or `ai` role when the app has one.
 * `runtime`: the runtime updates endpoint, for a caller with the `admin` role when the app has one.
 * `appName`: the app's name, which ends the admin app's tab titles.
 * `appIcon`: the path of the app's own icon, its favicon, when the project has one; the sidebar's logo draws it.
 * `signIn`: for a visitor who is not signed in, the resources they could use once signed in, with what to tell them.
 * `bottomBar`: the tabs on phones, of the bottom bar that names the caller's active role.
 * `maps`: the map style the admin app draws maps with, and the layers of raster tiles its maps may switch to.
 * `files`: the hosts besides the page's own whose images the admin app draws with the page's referrer.
 * `sources`: the other APIs whose resources the admin app draws for the caller.
 * `replica`: on a read replica, how its replication stands (see `ReplicaState`).
 */
/**
 * The app's shell as the caller sees it: trees at the end of the top bar and in a banner below it, each with the reads
 * that draw it, and the app's own actions in the top bar, links and flows on no record, those whose `when` fails for the
 * caller already left out.
 */
/** The shell as `/meta` gives it to the caller: its trees, its actions, and its function reads, which they read as `@data.<name>`. */
export type MetaShell = { topBar?: Array<{ tree: LayoutNode; reads: ReadPlan }>; topBarEnd?: Array<{ tree: LayoutNode; reads: ReadPlan }>; banner?: Array<{ tree: LayoutNode; reads: ReadPlan }>; actions?: ActionModel[]; data?: Record<string, ShellRead> }

/** Where a frame element's page lies on the app's origin, and the SHA-256 it is checked by before it draws, when built. */
export type MetaFrame = { src: string; sha256?: string }

export type Meta = { appName: string; protobaseVersion?: string; appIcon?: string; resources: ResourceModel[]; views: ViewModel[]; pages?: PageModel[]; dialogs?: DialogModel[]; account?: PageModel; permissions?: Record<string, ResourcePermissions>; reader?: ReaderValues; shell?: MetaShell; deleteBlockers?: Record<string, DeleteBlockers>; maxBatchOperations?: number; userMenu?: UserMenuModel; signIn?: SignInViewModel[]; bottomBar?: Omit<BottomBarModel, 'roles'>; assistant?: { url: string }; runtime?: { url: string }; errorReporting?: { dsn: string; environment?: string; release?: string; tags?: Record<string, string>; urlQueries?: true }; linkSchemes?: string[]; maps?: { style: string; layers?: MapLayerModel[] }; notifications?: { bell?: true; webPushKey?: string }; status?: true; calls?: true; relay?: { resources: string[]; calls?: string[] }; locale?: 'en' | 'nl'; texts?: AppTexts; files?: { trustedHosts: string[] }; documents?: Record<string, Array<{ name: string; type: string; extension: string; filename?: string }>>; sources?: SourceRef[]; replica?: ReplicaState; frames?: Record<string, MetaFrame>; analytics?: { posthog: { key: string; host: string }; consentUrl?: string } }

/**
 * How the replication of a read replica stands: `streaming` while it keeps up with the primary, `behind` while it
 * receives the primary's changes but is far behind, `disconnected` while it receives none. `replayedAt`, when known, is
 * when the newest change it has was made on the primary.
 */
export type ReplicaState = { replication: 'streaming' } | { replication: 'behind' | 'disconnected'; replayedAt?: string }

/**
 * A map of raster tiles a map may switch to in place of the style's: `tiles` is its URL with `{z}`, `{x}` and `{y}`,
 * `attribution` the credit shown while it is, `bounds` `[west, south, east, north]` where its tiles are.
 */
export type MapLayerModel = { id: string; label: string; tiles: string; attribution: string; bounds?: [number, number, number, number]; maxzoom?: number }


/**
 * Another Protobase API as `/meta` names it: `url` is its resources API (`.../api/v1`), `label` its name as people read
 * it, and `resources` the ones the app draws from it, with its own `/meta` and data, at their own addresses.
 */
export type SourceRef = { url: string; label: string; resources: string[] }

/** The app's own texts in one language: the language and the messages by key, `<ns>:<key>` for a namespace's. */
export type AppTexts = { locale: string; messages: Record<string, string> }

export type MetaResult = { status: 'modified'; meta: Meta; etag: string } | { status: 'unchanged' }

/** What the caller may do with one record; `fields` maps each readable field to `edit` or `read`, hidden ones are absent. */
export type RecordPermissions = { update: boolean; delete: boolean; actions?: string[]; fields?: Record<string, 'edit' | 'read'> }

export type Stored<T> = { record: T; etag: string; permissions?: RecordPermissions }

/** A resized copy of an image, by the field's `.variants()`: its link and type, and the box it is resized into. */
export type StoredFileVariant = { url: string; type: string; width?: number; height?: number }

/**
 * A file field as records carry it. `url` downloads it: signed and valid one to two hours for a private file, permanent
 * for a public one, the URL itself for an external one. An image may have `variants` by name and a `placeholder`, its
 * ThumbHash in base64. Send `uri` back unchanged to keep the file, or `null` to clear it.
 */
export type StoredFile =
  | { uri: string; name: string; type: string; size?: number; url?: string; placeholder?: string; variants?: Record<string, StoredFileVariant> }
  | { uri: string; missing: true }

/** A reference to a record created earlier in the same batch (`ref` on its `create`). */
export type BatchRef = { $ref: string; field?: string }

type Key = string | number | readonly (string | number)[] | BatchRef

/**
 * One operation of `POST /api/v1:batchWrite`. The batch runs in a single transaction: either every operation is
 * applied or none is, and a failure names the operation that caused it.
 */
export type BatchOp =
  | { op: 'create'; resource: ResourceRef; data: Record<string, unknown>; ref?: string }
  | { op: 'update'; resource: ResourceRef; key: Key; data: Record<string, unknown>; etag?: string }
  | { op: 'delete'; resource: ResourceRef; key: Key; etag?: string }
  /** Renumbers `field` of the records so they sort in the order of `keys`; `etags` maps each key (as URL text) to its ETag. */
  | { op: 'reorder'; resource: ResourceRef; field: string; keys: Key[]; start?: number; etags?: Record<string, string> }
  /**
   * Puts `key` just after `after` (first when null) in the list `filter` reads, ordered by `field`, while the record
   * after `after` there is still `before` (null: none; omitted: not checked); otherwise the batch is refused with 412.
   */
  | { op: 'move'; resource: ResourceRef; field: string; key: Key; after: Key | null; before?: Key | null; filter?: string }

/**
 * One entry per operation, in order. A `reorder` or `move` lists every record it numbered, in order, with its new ETag
 * and `previous`, its value of the field before.
 */
export type BatchOpResult =
  | { op: 'create'; resource: string; ref?: string; record: Record<string, unknown>; etag: string }
  | { op: 'update'; resource: string; record: Record<string, unknown>; etag: string }
  | { op: 'delete'; resource: string; deleted: true }
  | { op: 'reorder'; resource: string; records: Array<{ record: Record<string, unknown>; etag: string; previous: unknown }> }
  | { op: 'move'; resource: string; records: Array<{ record: Record<string, unknown>; etag: string; previous: unknown }> }

export type BatchResult = { results: BatchOpResult[] }
