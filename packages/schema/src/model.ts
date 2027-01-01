import type { Rollup } from './computed/rollup'
import type { Lookup } from './lookup/lookup'
import type { DerivedModel } from './derived/derived-model'
import type { EffectModel } from './effects/effect-model'
import type { SyncModel } from './sync/sync-types'
import type { BucketsModel } from './buckets/buckets-model'
import type { ImageVariant } from './files/file-options'
import type { BadgeTone } from './badge-tones'

/** A field's storage type, as `f.*` declares it; see [Field types](docs/website/src/content/docs/reference/data-config.mdx#field-types). */
export type FieldType =
  | 'text' | 'integer' | 'bigint' | 'decimal' | 'boolean' | 'date' | 'timestamp'
  | 'uuid' | 'enum' | 'json' | 'relation' | 'file' | 'currency' | 'country' | 'mail_sender'

/**
 * A field of a resource as the server and the app see it, built from its `f.*` builder and options; see
 * [Field options](docs/website/src/content/docs/reference/data-config.mdx#field-options).
 */
export type FieldModel = {
  /** The field's name: in URLs, the API, filters and sorts. */
  name: string
  /** The table column it reads and writes: the snake_case of the name unless `.column()` says otherwise. */
  column: string
  /** Its storage type. */
  type: FieldType
  /** Whether the value may be `null` (`.optional()`). */
  nullable: boolean
  /** Never written through the API (`.readOnly()`). */
  readOnly: boolean
  /** May appear in filters and filter widgets (`.filterable()`). */
  filterable: boolean
  /** May appear in `order_by` and sorts (`.sortable()`). */
  sortable: boolean
  /** Other names filters may use for the field (`.alias()`). */
  aliases: string[]
  /** An enum's values, in order. */
  enumValues?: string[]
  /** A relation's target. */
  relation?: {
    /** The resource it points at. */
    resource: string
    /** The columns of this table holding the other record's key, in the order of that key. */
    columns: string[]
    /** Which of its records may be picked (`.picks()`): those the caller may do `can` on, by their role in each organization. */
    picks?: {
      /** `update`, `delete` or an action the resource declares. */
      can: string
    }
  }
  /** Never sent with the record; revealed one value at a time (`.sensitive()`). */
  sensitive?: true
  /** Stored encrypted, and sensitive too (`.encrypted()`). */
  encrypted?: true
  /** Its reveal needs a strong sign-in this recent, and it is sensitive too (`.strongSignIn()`). */
  strongSignIn?: {
    /** The most minutes since the sign-in, or its confirmation, proved a passkey or a second step. */
    minutes: number
  }
  /**
   * In `/meta` only: the caller may write the field but not read it, as its own `.access()` write rule allows. It comes
   * sensitive, with no value to reveal, and the form edits it only where the view's layout names it.
   */
  writeOnly?: true
  /** A value the form prefills, or `db` when the database supplies it (identity, now(), ...). */
  default?:
    | {
        /** The value a create uses when none is given (`.default()`). */
        value: unknown
      }
    | {
        /** The database supplies the value (`.dbDefault()`). */
        db: true
      }
  /** A file field's allowed types (empty: any), largest upload in bytes, provider, and what each upload writes. */
  file?: FileFieldModel
  /** A job fills it from the prompt after a create or an update of a field the prompt names (`.ai()`). */
  ai?: {
    /** The prompt, with `{{field}}` placeholders. */
    prompt: string
  }
  /** The database keeps it from the records of another resource (`.rollup()`). */
  rollup?: Rollup
  /** The database computes it from the record's other fields (`.formula()`). */
  formula?: string
  /** A lookup field: the linked record's field it shows, which has no column of this table (`.lookup()`). */
  lookup?: Lookup
  /**
   * A reader field: worked out on the server for the person reading, once per page of records, from the record's
   * fields `reads` names, and stored nowhere (`.reader()`).
   */
  reader?: {
    /** The record's own fields it reads. */
    reads: string[]
  }
  /** A rollup's or formula's decimal, for the column `protobase migration` adds. */
  decimal?: {
    /** Its number of digits. */
    precision: number
    /** Its number of digits after the point. */
    scale: number
  }
}

/** A file field's settings, as `/meta` gives them; see [Files](docs/website/src/content/docs/reference/files.mdx). */
export type FileFieldModel = {
  /** The content types an upload may have, exact or `type/*`; any when empty. */
  accept: string[]
  /** The largest upload, in bytes. */
  maxSize: number
  /** The name of the storage provider the files go to. */
  provider: string
  /** The fields each upload writes: those of `.derive()`, the placeholder's, the type's and the size's. */
  derive?: string[]
  /** The text field holding each image's ThumbHash, base64 (`.placeholder()`). */
  placeholder?: string
  /** The text field holding each file's media type, which serving and file viewers read (`.typeField()`). */
  typeField?: string
  /** The integer field holding each file's size in bytes (`.sizeField()`). */
  sizeField?: string
  /** The resized copies stored beside each image, by name (`.variants()`). */
  variants?: Record<string, ImageVariant>
  /** What is stored instead of an uploaded image, when the upload is not kept. */
  original?: ImageVariant
  /** Whether a value may also be an https URL of a file elsewhere, drawn and linked as it is (`.externalUrls()`). */
  external?: true
  /** The camera a phone or tablet opens instead of its file picker: `environment` (rear) or `user` (front) (`.capture()`). */
  capture?: 'environment' | 'user'
  /** Drawn by hand on a pad on the screen instead of chosen (`.signature()`). */
  signature?: true
}

/** `digitsEnd`: only the end of the value's digits, spaces, `+` and dashes ignored (phone numbers). */
export type SearchMatch = 'digitsEnd'

/**
 * A resource as the server and the app see it: a table, its fields and what the API does with them, built by
 * `resource(...).toModel()`; see [resource()](docs/website/src/content/docs/reference/data-config.mdx#resource).
 */
export type ResourceModel = {
  /** The resource's name: its address (`/api/v1/<name>`, `/<name>` in the admin) and how other config refers to it. */
  name: string
  /** The table it reads and writes. */
  table: {
    /** The table's schema; the search path decides when omitted. */
    schema?: string
    /** The table's name. */
    name: string
  }
  /** Its fields, by field name: each a column of its table. */
  fields: Record<string, FieldModel>
  /**
   * Its lookup fields, by field name (`.lookup()`): each shows a field of a linked record and has no column of its own.
   * A read's model, such as `/meta`'s, has those the caller may read among its `fields` instead.
   */
  lookups?: Record<string, FieldModel>
  /**
   * Its reader fields, by field name (`.reader()`): each worked out for the caller as a read returns its records, with no
   * column. A read's model, such as `/meta`'s, has those the caller may read among its `fields` instead.
   */
  readers?: Record<string, FieldModel>
  /** The fields of its key, in order; records are addressed by it. */
  primaryKey: string[]
  /** The field a delete sets instead of removing the row, and lists leave such rows out (`.softDelete()`). */
  softDelete?: string
  /** The field that separates tenants: every query is limited to the caller's tenant (`.tenant()`). */
  tenant?: string
  /**
   * `memberships`: lists also read the other tenants the caller is a member of, each as the caller's role there allows
   * (`.tenant(pick, { across })`); a record's own reads and every write stay in the caller's tenant. `all`, in the model
   * of a caller whose role is granted `<resource>.read.all_organizations`: lists read every tenant's records and those
   * of none, which are also read one by one.
   */
  tenantAcross?: 'memberships' | 'all'
  /** Field names that the bare-text `search` filter matches against. */
  search?: string[]
  /** How a search field matches when not by containing the word; see `SearchMatch`. */
  searchMatch?: Record<string, SearchMatch>
  /** The field holding the owning user's id; `.own` capability scopes filter on it. */
  owner?: string
  /** The field holding the id of the user who created the record (`.author()`): creates set it, no request may. */
  author?: string
  /** The integer field holding the records' order by hand (`.position()`), 1 the first. */
  position?: {
    /** The integer field, 1 the first record. */
    field: string
    /** The relation whose records each have an order of their own, as an invoice's items do; one order for all records when omitted. */
    within?: string
    /** The records each record ranks after while they are pending, such as the tasks it waits for (`.position(..., { after })`). */
    after?: PositionAfterModel
  }
  /** The records its records belong to, and the access on them writing its records needs (`.parent()`). */
  parents?: ParentModel[]
  /** The fields that name the record each of its records belongs to, of several resources (`.parentNamedBy()`). */
  parentNamedBy?: NamedParentModel
  /** The two relations a link resource joins (`.links()`), so each side lists the other at `/{parent}/{key}/{resource}`. */
  links?: readonly [string, string]
  /** The events its changes raise (`.events()`), the catalogue subscriptions pick from. */
  events?: EventModel[]
  /** Whether every change of its records is kept, with who made it (`.history()`). */
  history?: true
  /** The fields whose changes are not captured (`.history({ ignore })`): an update of only those keeps nothing. */
  historyIgnore?: string[]
  /** Whether people who may read its records comment on them (`.comments()`). */
  comments?: true
  /** Whether open pages refresh as soon as its records change (`.live()`). */
  live?: true
  /**
   * The resources whose changes refresh its open pages in place of its own (`.live({ reads })`), for one backed by a
   * database view: its own table is not captured, and a change names no record of it.
   */
  liveReads?: string[]
  /**
   * `false` (`.live({ triggers: false })`): its live queries come from the change stream alone, which reads the WAL, so
   * no trigger captures its changes for live updates, and a write to it costs no more than the write itself.
   */
  liveTriggers?: false
  /** The field whose change makes a record's new ETag (`.etagFrom()`), in place of a `version` or `updated_at` column found by name. */
  etagFrom?: string
  /** The app's declared action capabilities, by name with their display labels. */
  actionCapabilities?: Readonly<Record<string, string>>
  /** Which rights can name individual records, and how to reach their parent. */
  recordGrants?: {
    /** The grantable operations and declared actions. */
    actions: readonly string[]
    /** The relation field pointing at the next resource up. */
    parent?: string
  }
  /** Whether role wildcards such as `*.read` leave it out, so only `*` and capabilities naming it grant it (`.explicitGrants()`). */
  explicitGrants?: true
  /**
   * The fields of a unique key whose conflict on create answers the record already holding those values, to a caller
   * who may read it (`.openExisting()`).
   */
  openExisting?: string[]
  /**
   * The database checks whose refusal the API names, by constraint name, each with the label shown for it
   * (`.checks()`).
   */
  checks?: Record<string, CheckModel>
  /** The resource it is a time rollup of, and how (`.bucketsOf()`): the database writes its rows, the API only reads them. */
  buckets?: BucketsModel
  /** The values worked out from other records for each of its records, kept current by Protobase (`.derive()`). */
  derived?: DerivedModel[]
  /** The effects that keep outside objects in step with its records (`.effects()`, and `.effect()` on a field). */
  effects?: EffectModel[]
  /** The outside system it is kept in step with (`.sync()`). */
  sync?: SyncModel
}

/** What happened to a record: `delete` and `undelete` include setting and clearing a soft delete field. */
export type EventOperation = 'create' | 'update' | 'delete' | 'undelete'

/**
 * An event a resource declares. It fires for a change whose operation is listed and that passes every condition:
 * `when` on the record after the change, `from` on the record before it, `becomes` turning true (false or no record
 * before, true after), one of the `changed` fields changing, and a code predicate when `match` is set. See
 * [Declaring events](docs/website/src/content/docs/reference/events.mdx#declaring-events).
 */
export type EventModel = {
  /** `<resource>.<name>`, such as `orders.created`. */
  name: string
  /** The operations it fires for. */
  operations: EventOperation[]
  /** A filter the record after the change must pass. */
  when?: string
  /** A filter the record before the change must pass. */
  from?: string
  /** A filter that must turn true with the change: false or no record before, true after. */
  becomes?: string
  /** Fields of which at least one must change. */
  changed?: string[]
  /** A code predicate decides too; it stays in the config. */
  match?: true
}

/** A sort: fields with their direction, the first deciding most. */
export type SortSpec = Array<[field: string, direction: 'asc' | 'desc']>

/** A value that survives `JSON.stringify` unchanged, as a block's or a frame element's props in a view must be. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

/** One part of a record's key: a number for integer keys, text for the others (`bigint` included). */
export type KeyValue = string | number

/** One page of a list, as the query package reads it from the database. */
export type ListQuery = {
  /** The rows it keeps, already checked against the resource. */
  filter?: CheckedFilter
  /** The order; the primary key decides ties. */
  sort?: SortSpec
  /** The fields it reads, by name; every field when omitted. */
  columns?: string[]
  /** Where the page starts: a cursor from a previous page. */
  cursor?: string
  /** Whether the page comes after the cursor (the default) or before it. */
  direction?: 'after' | 'before'
  /** The most rows the page holds. */
  limit: number
}

/** Where a list page's filters sit on a wide screen: in a `bar` over the list, or a `panel` beside it. */
export type FilterLayout = 'bar' | 'panel'

/** Where a list's map display looks: the centre in decimal degrees, and MapLibre's zoom, from 0 to 22. */
export type MapView = {
  /** The centre's latitude, in decimal degrees. */
  latitude: number
  /** The centre's longitude, in decimal degrees. */
  longitude: number
  /** MapLibre's zoom, from 0 to 22. */
  zoom: number
}

/** Which month or week a list's calendar display shows: the grid's `scale`, and a UTC day (`YYYY-MM-DD`) in it. */
export type CalendarView = {
  /** A month of whole weeks, or one week. */
  scale: 'month' | 'week'
  /** A day in the month or week, as `YYYY-MM-DD`. */
  day: string
}

/** Which week, month or quarter a list's timeline display shows: its `scale`, and a day (`YYYY-MM-DD`) in it. */
export type TimelineView = {
  /** A week from Monday, a month, or a quarter from January, April, July or October. */
  scale: 'week' | 'month' | 'quarter'
  /** A day in the week, month or quarter, as `YYYY-MM-DD`. */
  day: string
}

/**
 * A place in the app: a resource's list, one of its records, its create form, or a composed page. A record's `key` is
 * its one value or its parts, as the record API takes them; `readAppPath` gives it back as the API's text form. A create
 * form's `values` fill in fields of the new record by name, as text (`{ listing_id: '42' }`). A list's `map` is where its
 * map display looks, its `calendar` the month or week its calendar display shows, and its `timeline` the period its timeline display shows. See [Addresses](docs/website/src/content/docs/reference/layouts.md#addresses).
 */
export type AppAddress =
  | {
      /** A resource's list. */
      kind: 'list'
      /** The resource listed. */
      resource: string
      /** A named list of the resource's view (`.namedList(...)`); its own list when omitted. */
      list?: string
      /** An AIP-160 filter on the list. */
      filter?: string
      /** An AIP-132 order of the list. */
      orderBy?: string
      /** The display the list shows in, by name; its default when omitted. */
      display?: string
      /** Where its filters sit. */
      filterLayout?: FilterLayout
      /** Where its map display looks. */
      map?: MapView
      /** The month or week its calendar display shows. */
      calendar?: CalendarView
      /** The week, month or quarter its timeline display shows. */
      timeline?: TimelineView
      /**
       * The saved search the list was opened from, by its key in the text form the record API takes: while the list's
       * filter differs from the search's, the list offers to update the search.
       */
      savedSearch?: string
    }
  | {
      /** One record. */
      kind: 'record'
      /** The record's resource. */
      resource: string
      /** The record's key: its value, or its parts for a composite key. */
      key: KeyValue | readonly KeyValue[]
      /**
       * The record's form, on a view whose record page opens as a read view or locked (`.recordMode(...)`): the page that
       * Edit opens. A view whose record page is always editable ignores it.
       */
      edit?: boolean
      /** The titles of the record page's collapsed groups that are open. */
      open?: readonly string[]
      /** The title of the record page's tab shown; the first tab when omitted. */
      tab?: string
      /**
       * The record's standard page, with its form, related records, Edit and Delete, on a view whose record page is
       * something else (`.record(...)`). A view without one ignores it.
       */
      standard?: boolean
      /** `join` when the page joins the record's call, as a ring's Accept and a call mark's Join open it. */
      call?: 'join'
      /**
       * An earlier saved version of the record, by its number, as a field type that keeps versions draws it, such as a
       * workflow's graph: the record page shows it read-only, as its read view.
       */
      version?: number
      /** The change its history shows, by the transaction that made it, wherever in the history it is. */
      change?: string
      /** The run a workflow's page shows on its graph, by its key, on the version it ran on; `{{field}}` takes it from a record. */
      run?: string
      /** The panel a focus page opens with, by a name its surface knows (`?panel=`). */
      panel?: string
      /** The related record whose file a focus page's surface shows, by its key (`?item=`). */
      item?: string
      /** The message whose thread a conversation page opens beside it, by its key (`?thread=`). */
      thread?: string
      /**
       * A file field of the record, by name, opened in the viewer the admin app has for its file's media type (`?file=`),
       * in place of the record page; the plain record page without a viewer for it.
       */
      file?: string
      /**
       * A document of the record, by name (`document()`), opened in the viewer the admin app has for its media type
       * (`?document=`), in place of the record page.
       */
      document?: string
      /**
       * The page's own parameters by name, such as the tab of a strip whose tabs the view names a parameter for
       * (`l.tab(..., { param: 'branch' })`), or of a block tree's `<Tabs param>`: `?branch=development`.
       */
      params?: Readonly<Record<string, string>>
    }
  | {
      /** The form for a new record. */
      kind: 'create'
      /** The resource the record is created in. */
      resource: string
      /** Fields of the new record filled in by name, as text; a start the person can change. */
      values?: Readonly<Record<string, string>>
      /** The step of the create page's `<Steps>` shown, by name (`<Step name>`); the first step when omitted. */
      step?: string
    }
  | {
      /** A composed page. */
      kind: 'page'
      /** The page's name. */
      page: string
      /** The name of the page's tab shown (`<Tab name>`); the first tab when omitted. */
      tab?: string
      /** The page's parameters by name, as its `SelectInput`s and a block's `select` write them into the query: `?window=7d`. */
      params?: Readonly<Record<string, string>>
    }
  | {
      /** The page of a form people fill in, `/-/forms/<name>` (`formTemplate(...)`, or a form of a `formSource(...)`). */
      kind: 'form'
      /** The form's name; the page that lists the forms the reader may fill in when omitted. */
      form?: string
      /** The record it is filled in about, such as `{ resource: 'jobs', key: '{{id}}' }`. */
      about?: {
        /** The resource it is a record of. */
        resource: string
        /** Its key, often a placeholder. */
        key: string
      }
      /** The key of a filled-in form it opens again, often a placeholder. */
      submission?: string
    }
  | {
      /**
       * The app's root, `/`, which opens the first page the reader may see, as their roles give it, such as a member's
       * overview and staff's dashboard: a Cancel or "Go to the console" that suits everyone.
       */
      kind: 'home'
    }

/**
 * How a value is shown: `badge` as a coloured badge, `code` in monospace (a list's identifier column), `percent` with a
 * % sign, `signed` as a number with its sign, green above zero and red below, `bytes` a whole number of bytes in the
 * largest binary unit it fills, such as `1.5 GiB`, the exact count on hover; a boolean's `icon` as its view's `icon`
 * while true, named by its `iconLabel`, and as nothing while false; a text field's
 * `email`, `phone` and `url` as a link that writes, calls or opens it, edited with the keyboard for it. `relative`,
 * `absolute` and `compact` are carried in `/meta` for apps that render their own lists. `text` shows an enum as plain
 * words instead of its badge: its label from `valueLabels`, else its value as stored.
 * `duration` shows a number of milliseconds in its largest unit, such as `850 ms`, `1.8 s` or `2 min 5 s`, after the
 * view's prefix, `for 1.8 s` with `.prefix('for ')`; `seconds` shows it in seconds with one decimal, such as `125.0 s`.
 * `decimal-bytes` shows a whole number of bytes as `bytes` does, in decimal units of 1000 instead, such as `1.5 GB`.
 */
export type FieldFormat = 'relative' | 'absolute' | 'compact' | 'percent' | 'signed' | 'bytes' | 'decimal-bytes' | 'icon' | 'badge' | 'code' | 'email' | 'phone' | 'url' | 'text' | 'duration' | 'seconds'

/**
 * The records a relation's picker offers in forms: those `filter` matches, an AIP-160 filter over the resource it points
 * at whose `{{@form.<field>}}` slots read the form's values, in `orderBy`'s order. See
 * [Relation choices](docs/website/src/content/docs/reference/ui-config.mdx#relation-choices).
 */
export type RelationChoicesModel = {
  /** Which records the picker offers, such as `host_id = {{@form.host_id}}`; it offers none while a value it reads is empty. */
  filter?: string
  /**
   * Set in `/meta` for a caller whose filter reads a field they may not read, which their `/meta` leaves out: the
   * picker offers them none rather than every record.
   */
  unavailable?: true
  /** The order it offers them in, such as `is_default desc, name`; the picker's own when omitted. */
  orderBy?: string
  /**
   * Fields of the records it offers, shown in a line under each one's name, as those records' view shows them and
   * joined by ` · `, such as `['kind', 'bridge', 'address']`: an empty value is left out, and a true/false field shows its
   * label while it is true.
   */
  detail?: string[]
  /**
   * A choice offered first that leaves the field empty, with what it means in a line under it, such as `{ label: 'No
   * network', detail: 'The VM has no NIC.' }`: picked, the field is sent empty, where a default would fill it otherwise.
   */
  none?: {
    /** The choice's name, such as "No network". */
    label: string
    /** The line under it that says what choosing it means. */
    detail?: string
  }
}

/**
 * What changing a choice field does, as a record's action would, for the first rule whose `when` holds on the record
 * with the field's new value, such as `verdict = 'changes_requested'`: with `confirm` or `fields`, a dialog titled `label`
 * asks `confirm` and for the record's `fields`, such as a note, and its submit writes the new value and those fields
 * together, while Cancel keeps the value the field had; `then` are calls and a go step that run once the change is
 * saved, their slots reading the record as saved, the dialog's fields included. No rule holding is a plain change.
 */
export type FieldChangeRule = {
  /** The title of the dialog that asks, and the rule's name in the problems startup reports. */
  label: string
  /** The condition on the record with the field's new value under which the rule applies; every change without it. */
  when?: string
  /** The question the dialog asks before the change is saved, such as "Ask for changes?". */
  confirm?: string
  /** Fields of the record the dialog asks for, saved with the new value, such as a note on why. */
  fields?: string[]
  /** Calls and a go step that run once the change is saved, their slots reading the record as saved. */
  then?: FlowStep[]
  /**
   * The resource of the record page whose own record `when` reads as `@root.<field>`, such as the go a file belongs to
   * and its count of files still undecided. Where the field is edited on no record page of it, `@root` reads empty.
   */
  root?: string
}

/** A view's hints for one field (`.fields((r) => ...)`); see [Names and columns](docs/website/src/content/docs/reference/ui-config.mdx#names-and-columns). */
export type FieldViewModel = {
  /** What the field is called, instead of its name in words. */
  label?: string
  /** A line under the field on the record page and in forms. */
  help?: string
  /** When `help` shows: always, or only while the record is edited; the view's `helpWhen` when omitted. */
  helpWhen?: HelpWhen
  /** When the field shows on the record page: always, the default, only on its form or only on its read view. */
  when?: ShowWhen
  /** Left off the create form, so a create leaves it empty or to its default; the server refuses it on a field a create needs. */
  notOnCreate?: true
  /** The question a form or a list cell asks before the field's value first changes; cancelling keeps the value. */
  confirm?: string
  /** What a change of the field does, by the first rule whose `when` holds for its new value (`FieldChangeRule`). */
  onChange?: FieldChangeRule[]
  /** How the value is shown. */
  format?: FieldFormat
  /** What the `icon` format's icon says, as its hover text and to a screen reader, such as `Not shaped yet`. */
  iconLabel?: string
  /** The records a relation's picker offers in forms; every record the reader may see when omitted. */
  choices?: RelationChoicesModel
  /**
   * Forms fill it from a barcode or QR code held before the camera: a text with the code, and a relation with the record
   * whose field `by` holds it.
   */
  scan?: {
    /** The field of the record a relation points at that holds the code, such as `sku`. */
    by?: string
  }
  /**
   * The text a `url` field's link shows instead of the address: fixed, such as `Error report`, or with `{{field}}`
   * placeholders filled from the record, such as `{{title}}`; the address shows when it comes out empty.
   */
  linkText?: string
  /** A text that runs over several lines: forms edit it in a box that grows with it, and its line breaks show. */
  multiline?: boolean
  /** Markdown: forms edit its source with a preview, and it shows rendered, raw HTML as text. */
  markdown?: boolean
  /** HTML: forms edit its source with a preview, and it shows sanitised; a value without a tag is plain text. */
  html?: boolean
  /** Text before a number wherever it is shown, such as `€`. */
  prefix?: string
  /** The ISO 4217 code of the currency a decimal is an amount of, such as `EUR`: lists show it as money in that currency. */
  currency?: string
  /** Text after a number wherever it is shown, such as a unit: `m²` shows `120 m²`. */
  suffix?: string
  /** How many decimals a number shows. */
  decimals?: number
  /**
   * An icon before the value on a card's meta row and above it in a section of key facts, by the names actions take
   * (`ruler`); an unknown name shows none.
   */
  icon?: string
  /** What an enum value reads as wherever it is shown; a value without one reads as itself in words (`enumLabel`). */
  valueLabels?: Record<string, string>
  /**
   * A line under an enum value where a form offers it, saying what it means, such as `{ desktop: 'UEFI with Secure
   * Boot and a TPM 2.0' }`: a form offers an enum whose values have one as a list of cards, each with its line.
   */
  valueDescriptions?: Record<string, string>
  /**
   * A badge tone or a hex colour per enum value, such as `{ paid: 'green', a: '#00a651' }`; a hex colour fills the badge.
   * A value without one is `neutral`.
   */
  valueColors?: Record<string, BadgeTone | (string & {})>
  /** Enum values that mark a wait rather than work, such as `queued`: a `Timeline` draws their segments striped. */
  waitingValues?: string[]
  /** `arrow` draws the field's badges as arrows pointing right, as on a rating scale such as the EU energy label. */
  badgeShape?: BadgeShape
  /**
   * The built-in field type, such as `members`, that shows and edits this field, with its props; without it, or for a storage type it does not show, the field shows as it would
   * without it.
   */
  widget?: FieldWidgetModel
  /**
   * A frame element (`frame()` of `@protobase/layout`) that edits the field on forms, declared with `needs: 'form'`, or
   * that opens a file field's file, declared with `needs: 'file'`. See
   * [Frame elements](docs/website/src/content/docs/reference/frames.md#a-field-or-a-file).
   */
  frame?: BlockElementModel
  /** The media types a file field's frame opens; files of others open in the viewer for their type. Every type without it. */
  frameTypes?: string[]
  /**
   * The relation fields whose records hold a file field's siblings, the files its viewer finds by name, nearest first:
   * the record's own other files, then those of the records that share its value of the first field, then of the
   * second, and so on. Without it, those of the records that share each of its relations a list filters by. See
   * [Sibling files](docs/website/src/content/docs/reference/files.mdx#sibling-files).
   */
  siblings?: string[]
}

/**
 * When a help line shows: `always`, the default, or only while the record is `editing`: on its form and the create
 * form, not on the record page's read view or its locked form. See
 * [The record page](docs/website/src/content/docs/reference/ui-config.mdx#the-record-page).
 */
export type HelpWhen = 'always' | 'editing'

/**
 * When a record page's field or layout item shows: `always`, the default; only while the record is `editing`, on its
 * form and the create form; or only while `reading` it, on the read view and the locked form. See
 * [Form and read view](docs/website/src/content/docs/reference/ui-config.mdx#form-and-read-view).
 */
export type ShowWhen = 'always' | 'editing' | 'reading'

/** `ShowWhen`, or an AIP-160 condition over the saved record, as `<Show when>` takes: the item shows while it holds. See "Form and read view" in the UI reference. */
export type RecordWhen = ShowWhen | (string & {})

/** How a field's badges are drawn: `arrow` points them right, as on a rating scale. */
export type BadgeShape = 'arrow'

/** A built-in field type by its name, such as `json` or `members`, and the plain data it is given. */
export type FieldWidgetModel = {
  /** The name the field type is registered under. */
  name: string
  /** The plain data it is given. */
  props?: Record<string, JsonValue>
}

/**
 * A way to show a list besides its table: a card per record, its content a tree of layout blocks (`cardTree`),
 * a map of the records at their `latitude` and `longitude`, each opening the card of the cards display named `cards`
 * (`map`), or a frame element (`frame`) drawing the rows the list page loads. A card's `amount` is the first of its fields with
 * a value, `footer` its fields with a value joined by bullets, and `flags` boolean fields shown as small badges of their
 * labels when true. `name` is what the address names (`?display=cards`); `label` and `icon` are its switch's. See
 * [List displays](docs/website/src/content/docs/reference/ui-config.mdx#list-displays).
 */
export type ListDisplayModel =
  | {
      /** A card per record. */
      kind: 'cards'
      /** What the address names (`?display=cards`). */
      name: string
      /** The display's name in the switch. */
      label?: string
      /** The display's icon in the switch. */
      icon?: string
      /** A file field shown as a picture across the card's top. */
      image?: string
      /** The card's title; the view's title when omitted. */
      title?: string
      /** The line under the title. */
      subtitle?: string
      /** Fields of which the first with a value shows in bold, such as a price or a rent. */
      amount?: string[]
      /** A field drawn as a badge with its value labels. */
      badge?: string
      /** A field shown in full as a block of monospaced text that wraps, such as a shell command, when it has a value. */
      code?: string
      /** A few small fields, such as dates, each shown when it has a value. */
      meta?: string[]
      /** Fields joined by bullets on a line at the card's bottom. */
      footer?: string[]
      /** Boolean fields shown as small badges of their labels when true. */
      flags?: string[]
      /** Related columns of the list (`c.related`) shown as lines of their dots at the card's bottom, by their names. */
      dots?: string[]
      /**
       * A tree of layout blocks for each card's content, once per record with that record as `@root`. It reads only the
       * record's own fields, its relations' names and its lookups. The server checks it against the resource as it
       * starts; `/meta` serves it, pruned for each caller.
       */
      cardTree?: BlockElementModel
      /** Where the card's further photos come from. */
      photos?: CardPhotosModel
      /** The button in the card's top right corner that saves the record to the user's own list, such as favorites. */
      favorite?: CardFavoriteModel
      /** The narrowest a card gets in the grid before a row holds one card fewer, in pixels; 240 when omitted. */
      minWidth?: number
      /** The space between cards, across and down, in pixels; 12 when omitted. */
      gap?: number
    }
  | {
      /** A map of the records at their position. */
      kind: 'map'
      /** What the address names (`?display=map`). */
      name: string
      /** The display's name in the switch. */
      label?: string
      /** The display's icon in the switch. */
      icon?: string
      /** The filterable number field holding each record's latitude, in decimal degrees. */
      latitude: string
      /** The filterable number field holding each record's longitude, in decimal degrees. */
      longitude: string
      /** The cards display whose card a chosen marker shows; the list's first cards display when omitted. */
      cards?: string
      /** The boolean field that is true when the record's position is approximate. */
      approximate?: string
      /** The boolean field that is false when the record's position is approximate. */
      exact?: string
      /** The number field holding the radius, in metres, of the circle around an approximate position. */
      radius?: string
      /** The radius, in metres, of the circle around an approximate position whose record states no area or radius. */
      defaultRadius?: number
      /** The field holding the GeoJSON geometry around an approximate position: a polygon, or a line such as a street. */
      area?: string
    }
  | {
      /** A column per value of an enum field, a card per record in its value's column, moved by dragging. */
      kind: 'board'
      /** What the address names (`?display=board`). */
      name: string
      /** The display's name in the switch. */
      label?: string
      /** The display's icon in the switch. */
      icon?: string
      /** The filterable enum field whose values are the columns, and which a card dragged to another column sets. */
      by: string
      /** The card's title; the view's title when omitted. */
      title?: string
      /** The line under the title. */
      subtitle?: string
      /** A field drawn as a badge with its value labels. */
      badge?: string
      /** A few small fields, such as dates, each shown when it has a value. */
      meta?: string[]
      /** A tree of layout blocks for each card's content, as a cards display's `cardTree` is. */
      cardTree?: BlockElementModel
    }
  | {
      /** The records on the days they cover, in a month grid or a week grid, moved to another day by dragging. */
      kind: 'calendar'
      /** What the address names (`?display=calendar`). */
      name: string
      /** The display's name in the switch. */
      label?: string
      /** The display's icon in the switch. */
      icon?: string
      /** The filterable date or timestamp field a record starts on. */
      start: string
      /** The filterable field of `start`'s type a record ends on; a record is on its start day alone when omitted. */
      end?: string
      /** The event's text; the view's title when omitted. */
      title?: string
    }
  | {
      /** The records as bars from their start day to their end day over a week, month or quarter, in lanes by a field, moved by dragging. */
      kind: 'timeline'
      /** What the address names (`?display=timeline`). */
      name: string
      /** The display's name in the switch. */
      label?: string
      /** The display's icon in the switch. */
      icon?: string
      /** The filterable date or timestamp field a record starts on. */
      start: string
      /** The filterable field of `start`'s type a record ends on; a record's bar is its start day alone when omitted. */
      end?: string
      /** The field whose values are the lanes; one lane when omitted. */
      group?: string
      /** The bar's text; the view's title when omitted. */
      title?: string
    }
  | {
      /** The rows drawn by a frame element of the list (`frame()` of `@protobase/layout` with `needs: 'list'`). */
      kind: 'frame'
      /** What the address names (`?display=map`). */
      name: string
      /** The display's name in the switch. */
      label: string
      /** The display's icon in the switch. */
      icon?: string
      /** The frame's element, with its props. */
      frame: BlockElementModel
      /** The fields it shows, loaded with the names of the records relations point at. */
      fields: string[]
    }

/**
 * Where a card's further photos come from: the records of `resource` whose relation `field` points at the card's record,
 * in `sort` order, each shown by its file field `image`. They come with the list's records, in the same request, so
 * an index on `field` and the sorted fields serves them. See
 * [Card photos](docs/website/src/content/docs/reference/ui-config.mdx#card-photos).
 */
export type CardPhotosModel = {
  /** The resource holding the photos. */
  resource: string
  /** Its filterable relation that points at the card's record. */
  field: string
  /** Its file field holding each photo. */
  image: string
  /** An AIP-132 order of the photos. */
  sort?: string
}

/**
 * The button in a card's top right corner that saves its record for the signed-in user: a record of `resource` whose
 * relation `field` points at the card's record, created on a press and deleted on the next. The resource has an owner,
 * so each user lists and saves their own. A visitor who is not signed in gets the resource's sign-in prompt instead
 * (`.signIn(...)` on its view). See [Favorites](docs/website/src/content/docs/reference/ui-config.mdx#favorites).
 */
export type CardFavoriteModel = {
  /** The resource holding the saved records, such as favorites. */
  resource: string
  /** Its filterable relation that points at the card's record. */
  field: string
  /** The button's accessible name, pressed while the record is saved; "Favorite" when omitted. */
  label?: string
}

/**
 * What a visitor who is not signed in is told about a resource they could use once signed in (`.signIn(...)`): on its
 * list page, in place of the list, and in the dialog of a card's favorite button or a list's "Save search" button
 * that saves to it. See
 * [Sign-in prompts](docs/website/src/content/docs/reference/ui-config.mdx#sign-in-prompts).
 */
export type SignInPromptModel = {
  /** The heading, such as "Keep the homes you like". */
  title: string
  /** A line under it, saying what signing in gives. */
  description: string
  /** What the visitor can do once signed in, one short line each. */
  benefits?: string[]
  /** The prompt's icon, a name `icon` hints take; a sign-in icon when omitted. */
  icon?: string
  /**
   * A page elsewhere where a visitor makes an account, `https:`, `http:` or `mailto:`, offered beside "Sign in". When
   * omitted, the app's own sign-up is offered if the server has open sign-up, and none otherwise.
   */
  signUp?: {
    /** The button's text, such as "Create an account". */
    label: string
    /** The page's address. */
    href: string
  }
}

/** A resource a visitor cannot open until they sign in, as `/meta` names it: what its view calls it, its icon and its prompt. */
export type SignInViewModel = Pick<ViewModel, 'resource' | 'names' | 'icon' | 'nav'> & {
  /** What the visitor is told. */
  signIn: SignInPromptModel
}

/**
 * The "Save search" button of a list page: it saves the list's filter as a record of `resource`, the signed-in user's
 * own, whose view lists them (`.searchesOf(...)`). A visitor who is not signed in gets the resource's sign-in prompt
 * instead. See [Saved searches](docs/website/src/content/docs/reference/ui-config.mdx#saved-searches).
 */
export type SaveSearchModel = {
  /** The resource holding the saved searches, whose view has `searchesOf` for this one. */
  resource: string
  /** The button's text, pressed while the filter is saved; "Save search" when omitted. */
  label?: string
}

/**
 * What a saved search is (`.searchesOf(...)`): the list page shows each of the user's searches, with its filters, its
 * `controls`, and the first records of `resource` it finds, newest first, and a link to all of them. See
 * [Saved searches](docs/website/src/content/docs/reference/ui-config.mdx#saved-searches).
 */
export type SearchesOfModel = {
  /** The resource searched, such as listings. */
  resource: string
  /** The text field holding the search's filter, as the list's address has it. */
  filter: string
  /** The text field holding the name the user gives a search, if any; without one, the search's filters are its title. */
  name?: string
  /** Enum and boolean fields changed in place on each search, such as how often to hear of new records. */
  controls?: string[]
  /**
   * With it, each search shows its records newest first by `field` (of `resource`) and marks those new to the user:
   * those whose `field` is after the search's `seenAt` (a timestamp field of this resource), which opening all of its
   * results sets to now.
   */
  unseen?: {
    /** When the user last opened the search's results. */
    seenAt: string
    /** The searched resource's timestamp that makes a record new, such as when it was published. */
    field: string
  }
  /** How many records each search shows at most; default every one it finds, loaded as its row scrolls. */
  limit?: number
}

/**
 * The records a record of a ranked resource may never rank above: the `key` values of the `resource` records whose
 * `field` holds its key, such as the tasks a task depends on, as long as they match `while`. A `reorder` that would put
 * a record at or above one of them, or one of them at or below it, is refused, and a ranked list or board drops it at
 * the first place below that keeps the order.
 */
export type PositionAfterModel = {
  /** The join resource, such as `task_dependencies`. */
  resource: string
  /** Its filterable relation that holds the dependent record's key. */
  field: string
  /** Its filterable relation that holds the key of the record depended on. */
  key: string
  /** An AIP-160 filter on the join records, such as `type = "blocked-by"`. */
  filter?: string
  /** An AIP-160 filter on the records depended on, which they keep the order only while they match, such as `status != "done"`. */
  while?: string
}

/** The access on a parent record that writing a record under it needs: reading it, or updating it. */
export type ParentAccess = 'read' | 'update'

/**
 * A record that a resource's records belong to through a relation field, such as an operation's VM: creating, changing,
 * deleting or undeleting a record needs `access` on the record `field` points at, checked with the caller's own access
 * rules on that resource; with `read`, every read of its records keeps to those whose parent the caller reads. See
 * [Records that belong to another](docs/website/src/content/docs/reference/access.mdx#records-that-belong-to-another).
 */
export type ParentModel = {
  /** The relation field that points at the parent record. */
  field: string
  /** The access on the parent record that writing needs. */
  access: ParentAccess
}

/** The record a record belongs to, named by two of its fields, so it may be of several resources; read by those who read that record. */
export type NamedParentModel = {
  /** The text field with the name of the parent's resource. */
  resource: string
  /** The text field with the parent's key. */
  key: string
  /** The primary key field of each resource a parent may be of, by its name. */
  among: Record<string, string>
}

/**
 * A database check that refuses a write, named by its constraint: a `CHECK` constraint of that name, or a trigger's
 * `raise exception ... using errcode = 'check_violation', constraint = '<name>'`. See
 * [Checks the database makes](docs/website/src/content/docs/reference/data-config.mdx#checks-the-database-makes).
 */
export type CheckModel = {
  /**
   * What the app shows when the check refuses a write, an ICU message whose `{field}` values come from the record as
   * the app has it, never from the database's error. Translated as `resources.<resource>.checks.<name>.label`.
   */
  label: string
  /** The field it is about, which the error names instead of the whole record (`_record`); a field of the resource. */
  field?: string
  /** With `field`, where inside its JSON value, as keys and indexes, such as `['name']`. */
  path?: (string | number)[]
}

/** A view's list page (`.list(...)`). */
export type ListModel = {
  /** The table's columns, in order. */
  columns: string[]
  /** The order the list starts in. */
  sort?: SortSpec
  /** An AIP-160 filter the list opens with when its address names none; the person can clear or change it, and a link's own filter replaces it. */
  filter?: string
  /** Defaults for the UI's search box. `ResourceModel.search` is authoritative for what `search(...)` matches on the server. */
  search?: string[]
  /** Other ways to show the list besides its table, in the order the switch shows them after it. */
  displays?: ListDisplayModel[]
  /** The display the list opens in when the address names none; the table when omitted. */
  default?: string
  /** The columns of related records among `columns`, each named there by its `name`. */
  relatedColumns?: RelatedColumnModel[]
  /**
   * The fields among `columns` edited in their cell, by a user who may change the record and the field; see
   * [Editing in the list](docs/website/src/content/docs/reference/ui-config.mdx#editing-in-the-list).
   */
  editable?: string[]
  /** What dragging changes, each off unless the list turns it on; see `ListDragModel`. */
  drag?: ListDragModel
}

/**
 * What a user may change by dragging in a list, each for a user who may update the field it writes. See
 * [Dragging in the list](docs/website/src/content/docs/reference/ui-config.mdx#dragging-in-the-list).
 */
export type ListDragModel = {
  /**
   * Re-ranking: in the resource's `.position()` order, without a parent's `within`, the table's rows and a board's cards
   * move by dragging them, at any time, rather than after **Reorder**.
   */
  rank?: boolean
  /**
   * Moving a board's card to another column: `true` saves its record with that column's value; a `BoardDragModel` saves
   * that value in another field, or lets only some columns take a card; a `BoardCallsModel` lets cards move only between
   * the columns it names, each drop calling its API function. The last two work when the board's field is read-only,
   * such as one the database computes.
   */
  board?: boolean | BoardDragModel | BoardCallsModel
  /**
   * Where the table's rows may land when re-ranked: the name of an API function, which a drop calls with the record's
   * key, the keys of the list in its order and the place it was dropped at, and which answers the place it may land at,
   * with why when that is another. See
   * [Drop rules](docs/website/src/content/docs/reference/ui-config.mdx#drop-rules).
   */
  rule?: string
}

/**
 * Which columns of a board take a card and what a drop writes, as `drag: { board: { set, columns } }`. A card dropped on
 * another column saves its record with the column's value in `set`; the record is then read again and the card lands in
 * the column its `by` value now puts it in. See
 * [Moving cards by another field](docs/website/src/content/docs/reference/ui-config.mdx#moving-cards-by-another-field).
 */
export type BoardDragModel = {
  /** The writable field a drop saves the column's value in, such as a `lane` a trigger turns into the computed `by`; `by` when omitted. */
  set?: string
  /** The values of the columns a card moves from and to; every column when omitted. A card in another column stays in it. */
  columns?: string[]
}

/**
 * Which columns of a board take a card and what a drop there does, as `drag: { board: { calls } }`: by each column's
 * value, the API function a drop on it calls with the record's key and the column's value, such as one that creates a
 * record of a related resource when `by` is computed from them, and the one its **Undo** calls. The record is then read
 * again and the card lands in the column its `by` value now puts it in. See
 * [Board drops](docs/website/src/content/docs/reference/ui-config.mdx#board-drops).
 */
export type BoardCallsModel = {
  /** By the value of each column that takes a card, the functions a drop there calls. */
  calls: Record<
    string,
    {
      /** The API function a drop on the column calls with `{ key, to }`. */
      call: string
      /** The API function **Undo** calls with the same body; without it the drop cannot be undone. */
      undo?: string
    }
  >
}

/**
 * A list column of the records of another resource that point at each row, directly or through a join resource, as a
 * dot per record in its status's colour, each opening the record (`c.related(...)`). See
 * [Related records in a list](docs/website/src/content/docs/reference/ui-config.mdx#related-records-in-a-list).
 */
export type RelatedColumnModel = {
  /** The column's name in the list's `columns`, which no field of the resource has. */
  name: string
  /** The column's header; the name in words when omitted. */
  label?: string
  /** The resource whose records it shows. */
  resource: string
  /** The filterable field of `resource` matched against the row's key, or with `through` against the join records' keys. */
  field: string
  /** The join records between the row and the shown ones, as a related section's. */
  through?: RelatedModel['through']
  /** An AIP-160 filter on the shown records. */
  filter?: string
  /** An AIP-132 order of the dots. */
  sort?: string
  /** The enum field of `resource` whose value colours each dot, by its view's `valueColors`. */
  status: string
}

/** A button of a date range filter: today, yesterday, the last 24 hours, 7, 30 or 90 days, or this month, quarter or year. */
export type DatePreset = 'today' | 'yesterday' | '24h' | '7d' | '30d' | '90d' | 'month' | 'quarter' | 'year'

/**
 * A filter widget above a list (`.filters((r, w) => ...)`), on a filterable field; see
 * [Filters and the chart](docs/website/src/content/docs/reference/ui-config.mdx#filters-and-the-chart).
 */
export type FilterWidgetModel = (
  | {
      /** A slider between the lowest and highest value. */
      kind: 'range'
      /** The field it filters. */
      field: string
      /** Whether the values' histogram is drawn behind the slider. */
      histogram: boolean
    }
  | {
      /** A menu of the field's values with counts. */
      kind: 'facets'
      /** The field it filters. */
      field: string
      /** Whether the menu has a search box, for long lists. */
      search: boolean
    }
  | {
      /** Buttons for date ranges. */
      kind: 'dateRange'
      /** The date or timestamp field it filters. */
      field: string
      /** The buttons it shows. */
      presets: DatePreset[]
    }
  | {
      /** A switch for a boolean field. */
      kind: 'toggle'
      /** The boolean field it filters. */
      field: string
    }
  | {
      /** A menu of boolean fields under one label; a record shows when any chosen field is true. */
      kind: 'flags'
      /** The boolean fields it offers. */
      fields: string[]
      /** The menu's label. */
      label: string
    }
) & {
  /** Shown behind the bar's "More filters" menu until it is picked there or set. */
  secondary?: boolean
}

/**
 * How a related section shows its records: `cards` as cards stacked full width; `record` as the fields of its one record
 * in full, with no card, for reading; the list's table or display when omitted.
 */
export type RelatedPresentation = 'cards' | 'compact' | 'record'

/**
 * One choice of a row button: a button that opens an address in the app named by the row's fields, such as
 * `{ label: '{{verb}}', to: { kind: 'record', resource: 'tasks', key: '{{task_id}}', tab: '{{tab}}' } }`, or the outside page
 * a field holds, such as `{ label: 'Error report', href: '{{report_url}}' }`.
 */
export type RowButtonChoice = {
  /** The button's text; `{{field}}` is replaced by the row's value, an enum value by its label. */
  label: string
} & (
  | {
      /**
       * Where it goes; `{{field}}` in its resource, key, tab, run, panel, filter, order or values is replaced by the row's
       * value. A filter's text value goes in quotes; one outside quotes is a number or `true`/`false`.
       */
      to: AppAddress
    }
  | {
      /** The outside page it opens, in a new tab: one `{{field}}` whose value is an `https:` URL. */
      href: string
    }
)

/**
 * A button on each row of a table or related section: one choice, or a list of them of which each row shows the first
 * whose fields it holds, so rows can open different kinds of places. A row whose choice leads nowhere, such as an
 * `href` field without an `https:` URL, shows no button.
 */
export type RowButtonModel = RowButtonChoice | readonly RowButtonChoice[]

/**
 * Records of another resource on the record page: those whose `field` holds this record's key or, with `through`,
 * those whose `field` holds one of the `key` values of the `through` records that point at this record (a join table).
 * With `from`, those whose `field` holds the value of that field of this record.
 * See [Related records](docs/website/src/content/docs/reference/ui-config.mdx#related-records).
 */
export type RelatedModel = {
  /** A related records section. */
  kind: 'related'
  /** The section's title. */
  title: string
  /** A line under the title. */
  help?: string
  /** The resource whose records it lists. */
  resource: string
  /** The filterable field of `resource` matched against this record's key, or with `through` against the join records' keys, or with `from` against that field's value. */
  field: string
  /** A field of this record whose value `field` is matched against instead of its key; not with `through`. */
  from?: string
  /** The join records between this record and the listed ones. */
  through?: {
    /** The join resource. */
    resource: string
    /**
     * Its filterable relation that holds this record's key; or, for join records that point at records of any resource,
     * its text field that holds the key, with `resourceField` and a `filter` of it on this resource.
     */
    field: string
    /** For a key held as text: its field that holds the name of the resource the key is of, which `filter` compares with this one. */
    resourceField?: string
    /** Its field whose values pick the listed records; its primary key when omitted. */
    key?: string
    /** An AIP-160 filter on the join records. */
    filter?: string
  }
  /** An AIP-160 filter on the listed records. */
  filter?: string
  /** An AIP-132 order of the listed records. */
  sort?: string
  /** Fields of `resource`, through relations too (`unitId.propertyId`): the table's columns, or the fields each card shows. */
  columns?: string[]
  /**
   * `cards` shows each record as a card stacked full width, its `columns` and `actions` on it; `compact` as a card of
   * one or two lines, its title and `time` on the first, its `columns` inline without labels and its `actions` beside
   * them; `record` shows the `columns` of the first record in full, with a link to its page; the list's table or display
   * when omitted.
   */
  presentation?: RelatedPresentation
  /** Named actions of `resource`'s view, by name, as buttons on each card; only with `presentation: 'cards'` or `'compact'`. */
  actions?: string[]
  /** A date or timestamp field of `resource` each compact card shows beside its title, as its view formats it; only with `presentation: 'compact'`. */
  time?: string
  /** An enum field of `resource` whose value colours each card's left edge, by its view's `valueColors`; only with cards. */
  tone?: string
  /** A button on each row, or each card, to an address its fields name. */
  button?: RowButtonModel
  /**
   * The relation field of `resource` whose record a row opens, for rows that are links between this record and another
   * (a join resource); by default the one relation in `resource`'s primary key besides `field`, when there is exactly one.
   */
  open?: string
  /** How many records it shows, the first in `sort` order; with more, it says so ("The first 10 of 37.") beside "View all", which opens the rest in the list. */
  limit?: number
  /** The display of `resource`'s list it opens in, such as `cards`; the list's default when omitted. */
  display?: string
  /** The text when nothing matches. */
  empty?: string
  /** Leave the section off the page while it has no records. */
  hideEmpty?: boolean
  /** Show how many records match beside the title, such as "Open tasks 3", as the reader may see them. */
  count?: boolean
  /** Whether it shows on the form, the read view or both, or a condition on the saved record that it shows while it holds. */
  when?: RecordWhen
  /**
   * The record's lines, such as an invoice's: every record of `resource` within this one, in their `.position()` order,
   * shown whole and edited in place on the record's form, saved with it; see
   * [Record lines](docs/website/src/content/docs/reference/ui-config.mdx#record-lines).
   */
  lines?: true | RecordLinesModel
}

/** How a record's lines show. */
export type RecordLinesModel = {
  /**
   * The fields of a line that are no columns: a **Details** button on the line opens them in a dialog, so a line may have
   * more fields than fit beside each other.
   */
  details: string[]
}

/**
 * A map of the record's position, its `latitude` and `longitude` fields in decimal degrees (WGS84), centred on a marker
 * at `zoom`: in the main column under `title`, or with `sidebar` as a sidebar card. The app draws it with the map style
 * its server names, and leaves it out without one. See [Maps](docs/website/src/content/docs/reference/ui-config.mdx#maps).
 */
export type MapSectionModel = {
  /** A map section. */
  kind: 'map'
  /** The section's title. */
  title: string
  /** The number field holding the record's latitude. */
  latitude: string
  /** The number field holding the record's longitude. */
  longitude: string
  /** MapLibre's zoom, from 0 to 22; 15 when omitted. */
  zoom?: number
  /** Drawn as a sidebar card instead of in the main column. */
  sidebar?: true
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/** How far back a record chart reaches, ending now: the last hour, day or week. */
export type RecordChartRange = '1h' | '24h' | '7d'

/**
 * Line graphs of numeric fields of the records of `resource` that point at the record through `field`, over their
 * timestamp `at`: the average or the maximum of each per minute over the last hour, per 5 minutes over the last day
 * and per hour over the last week, read through the aggregate API with the caller's access. A bucket without a sample
 * is a gap. See [Charts of related records](docs/website/src/content/docs/reference/ui-config.mdx#charts-of-related-records).
 */
export type RecordChartModel = {
  /** A chart of related records. */
  kind: 'chart'
  /** The section's title. */
  title: string
  /** The resource whose records it charts. */
  resource: string
  /** The filterable relation on `resource` that holds this record's key. */
  field: string
  /** The filterable timestamp field of `resource` the records are placed by. */
  at: string
  /** The numeric fields of `resource` it draws, one line each. */
  series: string[]
  /** The range it opens on; `1h` when omitted. */
  range?: RecordChartRange
  /** A line under the title. */
  help?: string
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/**
 * Bars of how many records of `resource` point at the record through `field`, per `granularity` of their date or
 * timestamp `at` over `range`, as a list's chart counts them: such as an objective's shipped tasks per week over 90
 * days. Read through the aggregate API with the caller's access. See
 * [Trends of related records](docs/website/src/content/docs/reference/ui-config.mdx#trends-of-related-records).
 */
export type RecordTrendModel = {
  /** A trend of related records. */
  kind: 'trend'
  /** The section's title. */
  title: string
  /** The resource whose records it counts. */
  resource: string
  /** The filterable relation on `resource` that holds this record's key. */
  field: string
  /** The filterable date or timestamp field of `resource` the records are counted by. */
  at: string
  /** How far back it reaches. */
  range: ChartRange
  /** How long each bar is. */
  granularity: ChartGranularity
  /** A line under the title. */
  help?: string
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/**
 * The record's changes, newest first, with who made each and the fields before and after: only fields the caller may
 * read. Needs `.history()` on the resource. See [Record history](docs/website/src/content/docs/reference/history.mdx).
 */
export type HistorySectionModel = {
  /** A history section. */
  kind: 'history'
  /** The section's title. */
  title: string
  /** How many changes it shows before Show more; 10 when omitted. */
  limit?: number
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/**
 * The record's comments, oldest first, each with its author and time, and a box to write a new one that mentions people
 * with `@`. Needs `.comments()` on the resource. See [Record comments](docs/website/src/content/docs/reference/comments.mdx).
 */
export type CommentsSectionModel = {
  /** A comments section. */
  kind: 'comments'
  /** The section's title. */
  title: string
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/**
 * The fields a thread reads of each tool call it draws between its messages: the tool's `name`, when it was called
 * (`time`), its `status`, whose values `done`, `error` and `running` give its mark, and what opens under it: its
 * `input` and `result`, shown as pretty JSON, and its `error`.
 */
export type ToolCallFields = {
  /** The tool's name: a text field. */
  name: string
  /** When it was called: a date or timestamp field the API can sort by. */
  time: string
  /** Its status: a text or enum field whose values `done`, `error` and `running` give its mark. */
  status: string
  /** What it was called with, shown as pretty JSON. */
  input?: string
  /** What it gave back, shown as pretty JSON. */
  result?: string
  /** Why it failed: a text field. */
  error?: string
}

/** The tool calls of a record's conversation, one record per call. */
export type RecordToolCallsModel = ToolCallFields & {
  /** The tool call resource. */
  resource: string
  /** The filterable relation of `resource` that holds this record's key. */
  field: string
}

/**
 * The conversation of a record: the latest `limit` records of the message resource `resource` whose relation `field`
 * holds the record's key, oldest first, each `text` under its `sender` and `time`, with earlier ones on request. The text
 * shows as markdown when the message resource's view marks it `.markdown()`, and as sanitised HTML when `.html()`. See
 * [Conversations](docs/website/src/content/docs/reference/ui-config.mdx#conversations).
 */
export type ThreadSectionModel = {
  /** A record's conversation. */
  kind: 'thread'
  /** The section's title. */
  title: string
  /** A line under the title. */
  help?: string
  /** The message resource. */
  resource: string
  /** The filterable relation of `resource` that holds this record's key. */
  field: string
  /** Who wrote each message: a relation, named as the record it points at, or a text field. Without it, the messages are one author's and show under no name. */
  sender?: string
  /** When each message was sent: a date or timestamp field the API can sort by. */
  time: string
  /** The message itself: a text field. */
  text: string
  /** A short line under each message, such as whether it was delivered: a text or enum field, its enum labels shown. */
  status?: string
  /** An AIP-160 condition over the saved record, such as `state = 'working'`: while it holds, the thread ends in a working indicator. */
  working?: string
  /**
   * The tool calls drawn between the messages in time order: the records of `calls.resource` whose filterable relation
   * `calls.field` holds this record's key, read by the fields it names.
   */
  calls?: RecordToolCallsModel
  /** How many of the latest messages it shows at first; 50 when omitted. */
  limit?: number
  /** What it says while there are no messages. */
  empty?: string
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/**
 * One element of a layout block tree, as `@protobase/layout`'s JSX makes it: a block's or a frame element's `type`,
 * its props and children, all plain data.
 */
export type BlockElementModel = {
  /** A built-in block's name, such as `Thread`, or a frame element's. */
  type: string
  /** Its props, plain data. */
  props: Record<string, JsonValue>
  /** The elements and text inside it. */
  children: Array<BlockElementModel | string>
  /** An element that is no built-in block, such as a frame element. */
  custom?: true
  /** What a client draws in place of such an element, such as where a frame does not draw. */
  fallback?: Array<BlockElementModel | string>
  /** Which of its props name what it reads. */
  reads?: unknown
  /** A frame element's spec, as `frame()` of `@protobase/layout` declares it. */
  frame?: unknown
  /** The app's named tree (`tree()`) the server expanded this element from, such as `DueBadge`. */
  from?: string
}

/**
 * A tree of layout blocks on the record page (`l.blocks`), checked and planned as a composed page's, inside the page's
 * own record: `@root`, which its bare names reach last. See
 * [Record pages](docs/website/src/content/docs/reference/layouts.md#record-pages).
 */
export type BlocksSectionModel = {
  /** A tree of layout blocks. */
  kind: 'blocks'
  /** Its root element: any block or frame element but a `Page`. */
  tree: BlockElementModel
  /** The reads that draw `tree`, as the server plans them for each caller: `@protobase/layout`'s `ReadPlan`. */
  reads?: unknown
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
  /**
   * The tree's own actions, links and flows, which its `<Action name>`s place on the record, or on a row of a function
   * read's answer in it, and which the record's rail does not show: as a composed page's own, they run on no record of
   * a view, their slots and `when` reading the row or the record, and open their dialogs on no record.
   */
  actions?: ActionModel[]
}

/**
 * A box that adds a message to the record's conversation: each send creates a record of `resource` with the text in
 * `text` and the record's key in the relation `field`, as the signed-in user. It shows only to a user who may create
 * them. See [Conversations](docs/website/src/content/docs/reference/ui-config.mdx#conversations).
 */
export type ComposerSectionModel = {
  /** A box that sends a message about the record. */
  kind: 'composer'
  /** The message resource. */
  resource: string
  /** The relation of `resource` each message gets the record's key in. */
  field: string
  /** The text field the message goes in. */
  text: string
  /** The hint in the empty box. */
  placeholder?: string
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/** How a section shows its fields on the read view: `facts` as a row of key facts; label/value rows when omitted. */
export type SectionPresentation = 'facts'

/** A titled group of fields on the record page; see [The record page](docs/website/src/content/docs/reference/ui-config.mdx#the-record-page). */
export type SectionModel = {
  /** A titled group of fields in the main column, editable where the user may write. */
  kind: 'section'
  /** The section's title. */
  title: string
  /** The fields it shows, in order. */
  fields: string[]
  /** A line under the title. */
  help?: string
  /** When `help` shows: always, or only while the record is edited; the view's `helpWhen` when omitted. */
  helpWhen?: HelpWhen
  /**
   * `facts` shows the read view's fields as a row of key facts, each value under its field's `icon`, instead of
   * label/value rows; the form edits them as any section's.
   */
  presentation?: SectionPresentation
  /** Whether it shows on the form, the read view or both, or a condition on the saved record that it shows while it holds. */
  when?: RecordWhen
}

/** An item of the record page (`.layout((r) => ...)` with `l`); see [The record page](docs/website/src/content/docs/reference/ui-config.mdx#the-record-page). */
export type LayoutItemModel =
  | SectionModel
  | {
      /** A read-only summary card beside the main column. */
      kind: 'sidebar'
      /** The fields it shows, in order. */
      fields: string[]
      /** Whether it shows on the form, the read view or both, or a condition on the saved record that it shows while it holds. */
      when?: RecordWhen
    }
  | RelatedModel
  | GroupModel
  | MapSectionModel
  | RecordChartModel
  | RecordTrendModel
  | GalleryModel
  | HistorySectionModel
  | CommentsSectionModel
  | ThreadSectionModel
  | ComposerSectionModel
  | BlocksSectionModel
  | TabModel

/** A titled group of sections and related tables on the record page, closed until opened with `collapsed`; see [Groups](docs/website/src/content/docs/reference/ui-config.mdx#groups). */
export type GroupModel = {
  /** A group of sections and related tables. */
  kind: 'group'
  /** Its heading, unique among the view's groups: the address names an open group by it. */
  title: string
  /** A line under the heading, shown while the group is closed too. */
  help?: string
  /** Show beside the heading how many records its related tables hold together, as the reader may see them. */
  count?: boolean
  /** The sections and related tables it holds, in order. */
  items: GroupItemModel[]
  /** Closed until the person opens it, or a link does. */
  collapsed?: boolean
  /** Whether it shows on the form, the read view or both. */
  when?: RecordWhen
}

/** An item a group may hold. */
export type GroupItemModel = SectionModel | RelatedModel

/** A tab of the record page, holding main-column items; a view's tabs stand together as one strip. See [Tabs](docs/website/src/content/docs/reference/ui-config.mdx#tabs). */
export type TabModel = {
  /** A tab of the record page. */
  kind: 'tab'
  /** Its label, unique among the view's tabs: the address names the open tab by it, unless it has a `param`. */
  title: string
  /** The main-column items it shows, in order. */
  items: TabItemModel[]
  /**
   * Shows the tab only while this condition on the record holds, such as `development_branch_id:*`, or only on the
   * form (`'editing'`) or the read view (`'reading'`); without it, while any of its items shows.
   */
  when?: RecordWhen
  /** The query parameter of the record's address that opens it, with `value`, as `?branch=development`, instead of `?tab=<title>`. */
  param?: string
  /** With `param`, the value that opens it; its title by default. */
  value?: string
  /**
   * With `param`, what the page says over the first tab when the address's parameter names no tab of it, such as a
   * branch since deleted: `{{value}}` is the value it names, as in `{{value}} is gone.`.
   */
  gone?: string
}

/** An item a tab may hold: any of the main column. */
export type TabItemModel =
  | SectionModel
  | RelatedModel
  | GroupModel
  | MapSectionModel
  | RecordChartModel
  | RecordTrendModel
  | GalleryModel
  | HistorySectionModel
  | CommentsSectionModel
  | ThreadSectionModel
  | ComposerSectionModel
  | BlocksSectionModel

/**
 * A record's photos as tiles in the main column under `title`, one large and the next few smaller, opening a lightbox
 * that steps through them all: first the record's own file field `image`, then the `image` of the records of
 * `photos.resource` whose relation `photos.field` points at it, in `photos.sort` order, as a cards display's `photos`
 * names them. See [Galleries](docs/website/src/content/docs/reference/ui-config.mdx#galleries).
 */
export type GalleryModel = {
  /** A gallery of photos. */
  kind: 'gallery'
  /** The section's title. */
  title: string
  /** The record's own file field, shown first. */
  image?: string
  /** The records holding the further photos. */
  photos?: CardPhotosModel
  /** Whether it shows on the form, the read view or both. */
  when?: ShowWhen
}

/** How far back a list's chart reaches. */
export type ChartRange = '7d' | '30d' | '90d' | '1y' | 'all'
/** How long each bar of a list's chart is. */
export type ChartGranularity = 'hour' | 'day' | 'week' | 'month'

/** A chart of records over time above a list, following its filters (`.chart(...)` with `field`). */
export type PeriodChartModel = {
  /** The date or timestamp field the records are counted by. */
  field: string
  /** How far back it reaches. */
  range: ChartRange
  /** How long each bar is. */
  granularity: ChartGranularity
}

/** A chart of records per value of a field above a list, following its filters (`.chart(...)` with `groupBy`). */
export type GroupChartModel = {
  /** The field whose values make the groups, such as a status or a relation; not a date. */
  groupBy: string
  /** Bars, the largest first, or a donut. */
  type: 'bar' | 'donut'
  /** A numeric field each group adds up, instead of counting its records. */
  sum?: string
  /** A numeric field each group averages, instead of counting its records. */
  average?: string
  /** How many values it shows, the largest. */
  limit: number
}

/** The chart above a list: records over time, or records per value of a field. */
export type ChartModel = PeriodChartModel | GroupChartModel

/**
 * How the record page opens to a user who may change the record: `edit`, the default, as its form, ready to change;
 * `read` as a read view of label/value tables, with an Edit button to the form; `locked` as the same form, locked until
 * Edit is pressed, where reading and editing look alike. A user who may not change it sees the read view in every mode.
 */
export type RecordMode = 'edit' | 'read' | 'locked'

/** How the record page shows that a save went through: a `toast` (the default) or on the Save `button`. */
export type SaveFeedback = 'toast' | 'button'

/** How wide a page's content is: a centred `column`, the default, or the `full` width of the content pane beside the sidebar. */
export type PageWidth = 'column' | 'full'

/**
 * What a named action does in the app: set fields of the record (`update`), create a record of another resource from it
 * (`create`), delete it (`delete`), go to an address in the app (`link` with `to`), open a link that leaves it (`link`
 * with `href`), `{{field}}` replaced by the record's values, have the model write a field (`ai`), or run a flow of
 * calls and dialogs (`flow`).
 */
export type ActionRun =
  | {
      /** Updates the record. */
      kind: 'update'
      /** The fields it sets, by name; a value that is exactly `{{input}}` is that input's answer. */
      values: Record<string, unknown>
    }
  | {
      /** Creates a record of `resource` as the caller, through its create rules, the server filling `values` from the record. */
      kind: 'create'
      /** The resource the record is made in. */
      resource: string
      /** The fields it is made with, by name: literals, `{{field}}` of the record, and `{{@form.<input>}}` answers. */
      values: Record<string, unknown>
      /** Goes to the record it made, once made, instead of staying on this one. */
      open?: boolean
    }
  | {
      /** Deletes the record, soft deleting when the resource does. */
      kind: 'delete'
    }
  | {
      /** Goes to an address in the app. */
      kind: 'link'
      /** The address, with `{{field}}` replaced by the record's values. */
      to: AppAddress
    }
  | {
      /** Opens a link that leaves the app, an `https:` or `http:` one in a new tab without the referrer. */
      kind: 'link'
      /**
       * The link (`https:`, `mailto:`), with `{{field}}` replaced by the record's values, percent-encoded; or only `{{field}}`,
       * the `https:` or `http:` URL the record holds, without which the action does not show.
       */
      href: string
    }
  | {
      /**
       * Opens a document of the record (`document()`), by name, in the viewer for its media type: the config writes it,
       * the server makes it a `link` to the record's address with `document`, so the app draws it as any link.
       */
      kind: 'open'
      /** The name of the record's document, as `document(name, ...)` in the config gives it. */
      document: string
    }
  | {
      /** Has the model write one field of the record from `prompt`, `{{field}}` replaced by the record's values, as the user. */
      kind: 'ai'
      /** The prompt, with `{{field}}` placeholders; `/meta` leaves it out. */
      prompt?: string
      /** The field it writes. */
      writes: string
    }
  | {
      /** Runs its steps in order on the record: opens a dialog and waits for its button, calls an API function, or goes where it says. */
      kind: 'flow'
      /** Its steps, in order. */
      steps: FlowStep[]
    }

/**
 * One step of a flow action (`a.flow`): `{ dialog }` opens the dialog layout of that name on the record and waits for
 * its button; `{ call, body }` posts `body` to the API function `call`, its `{{…}}`, `{{@form.x}}` and
 * `{{@data.<name>.x}}` slots filled from the record, the dialog's inputs, its function reads and the answers of the
 * named calls before it; `{ go }`, the last step, sends the person where it says, such as where a call's answer says.
 */
/**
 * A button of a flow's dialog beside its own, such as "Send test email": it posts its calls in order with what the
 * dialog holds, its secret inputs included, and the dialog stays open, so the person can try before going on.
 */
export type DialogButton = {
  /** Its text. */
  label: string
  /**
   * The line the dialog shows once its calls succeeded, in place of the done toast, its `{{…}}` filled from the form
   * and its named calls' answers, `@data.<name>`, such as "The server took the test email: it is on its way to you.";
   * under the inputs, until an answer changes or a button is pressed again. As lines, the first whose `when` holds.
   */
  ran?: string | DialogButtonLine[]
  /**
   * Lines of a call that answered yet refused, the first whose `when` holds over its answer, such as `[{ when:
   * '@data.test.delivered = false', text: '{{@data.test.error}}' }]`: it shows as the dialog's red line, as a failure does.
   */
  refused?: string | DialogButtonLine[]
  /** Its text while its calls run, such as "Sending…", beside the spinner. */
  sending?: string
  /** `false` sends without checking the inputs first, such as a test email sent before the sender is right. */
  checks?: false
  /** `line`: a refusal that names no input shows as a red line under the inputs, the server's words alone, until an answer changes. */
  failure?: 'line'
  /** `start`: it sits at the dialog's start, before Cancel, rather than beside the dialog's own button. */
  place?: 'start'
  /** The API functions it posts to, in order, their bodies filled as the dialog's own button's calls are. */
  calls: Array<{
    /** The API function it posts to, as in `functions/<call>.ts`. */
    call: string
    /** What it posts, its slots filled as a call step's `body` is. */
    body?: Record<string, unknown>
    /** What its `ran` and `refused` lines read its answer as, `@data.<name>`. */
    name?: string
  }>
}

/** A line of a dialog button's `ran` or `refused`: `text` while `when` holds, or always without it. */
export type DialogButtonLine = {
  /** A condition on the call's answer and the form, such as `@data.answer.sent = true`; the line shows always without it. */
  when?: string
  /** What the line says. */
  text: string
}

/** A step of a flow action (`a.flow`): a dialog it opens, an API function it calls, or a page it goes to. */
export type FlowStep =
  | {
      /** The name of the dialog layout it opens. */
      dialog: string
      /** Buttons beside the dialog's own, which run calls and leave it open. */
      buttons?: DialogButton[]
      /**
       * Opens only while this condition holds on what came before, such as `@data.choice.asks_production = true` or
       * `@form.plan = 'pro'`, else it is skipped and the calls after it run with the button before; a flow's first
       * dialog takes none.
       */
      when?: string
    }
  | {
      /** The API function it posts to, as in `functions/<call>.ts`. */
      call: string
      /** What it posts, its slots filled; a value that is one whole slot keeps its type, and one without a value is left out. */
      body?: Record<string, unknown>
      /** The name its answer goes by for the steps after it, as `{{@data.<name>.<key>}}`. */
      name?: string
      /** Runs only while this condition holds on the record and what came before, else it is skipped and its answer is none. */
      when?: string
      /**
       * How the flow ends when this call fails, such as one after the call that made the record: in a notice of
       * `text`, its slots filled as the call's body is, over what the server said, with a link `link` to `to`, such as
       * `{{@form.name}} is created, but its repository was not connected` and Open its page; any dialog closes.
       */
      failed?: {
        /** The words the flow ends in, its slots filled as the call's body is, over what the server said. */
        text: string
        /** The text of the link under them, given with `to`. */
        link?: string
        /** Where the link leads in the app, such as the record the flow made. */
        to?: AppAddress
      }
    }
  | {
      /**
       * The organization the person works in from this step on, such as `'{{organization_id}}'`: the session switches to
       * it, as the organization switcher does, and the app reads its pages again for it, so a go step after it opens a
       * record of that organization. Only the app's own sign-in, with organizations on, takes it.
       */
      switchOrganization: string
    }
  | {
      /**
       * Where it sends the person: a URL, such as `'{{@data.signin.url}}'`, which must turn out an `https:` URL or a
       * path of the app, or an address in the app, its `{{…}}` slots filled as a call's body is.
       */
      go: string | AppAddress
      /** Opens it in a new tab, leaving the app open. */
      newTab?: boolean
      /**
       * Goes there in place of this page in the history, keeping where the page is scrolled, such as this page's own
       * address with a parameter the answer gave, `{ kind: 'page', page: 'promote', params: { promotion: '{{@data.start.id}}' } }`,
       * so a reload, or coming back later, keeps following it.
       */
      replace?: boolean
      /**
       * Loads the place in the app in full, as the browser does a new address, rather than opening it in the page: a
       * page that reads the session only as it loads, such as a dashboard after a switch of the organization.
       */
      reload?: boolean
    }

/** A named action of a view (`.actions((a) => ...)`); see [Named actions](docs/website/src/content/docs/reference/layouts.md#named-actions). */
export type ActionModel = {
  /** The record action permissions a flow's functions need, as the server declares them in metadata. */
  requiresActions?: string[]
  /** The action's name, which `<Action name="..." />` places it by. */
  name: string
  /** The button's label. */
  label: string
  /**
   * The button's icon: `archive`, `arrow-right-left`, `ban`, `bath`, `bed`, `bell`, `bookmark`, `calendar`, `camera`, `copy`, `cpu`,
   * `door-open`, `download`, `external-link`, `file-text`, `hard-drive`, `heart`, `house`, `key`, `land-plot`, `leaf`, `memory`,
   * `network`, `play`, `plug`, `power`, `restart`, `ruler`, `send`, `server`, `stop`, `tag`, `terminal`, `upload`, `wallet` or
   * `wrench`; another name shows a lightning bolt.
   */
  icon?: string
  /** The question the button asks before it runs the action. */
  confirm?: string
  /** An AIP-160 condition over the record: the button asks `confirm` only on a record where it holds. */
  confirmWhen?: string
  /** Whether the action is offered for the rows selected in the list, running on each it applies to (`bulk`). */
  bulk: boolean
  /**
   * An AIP-160 condition over the record's own fields, as `status = 'running'`, for the records the action applies to.
   * It only decides what the buttons show; the API's access rules decide what may run.
   */
  when?: string
  /** What the button does on a record `when` does not hold for: it is left out, or shown disabled with `reason`. */
  otherwise?: 'hide' | 'disable'
  /** Why the button is disabled on a record `when` does not hold for, shown to the user. */
  reason?: string
  /** `danger` draws an action that destroys or interrupts something, such as Force off, in red. */
  variant?: 'danger'
  /** What it does. */
  run: ActionRun
  /** What the button asks for in a dialog before the action runs, which an update writes through `set` and a create or flow reads as `@form`. */
  inputs?: ActionInputModel[]
  /**
   * Whether the flow sends mail from the person's own mailbox (`mailbox: true`): its dialog offers to connect one
   * instead of running while none is linked.
   */
  mailbox?: boolean
  /** A flow that ends without the done toast (`quiet: true`), such as a rename whose dialog closes as the page reads again. */
  quiet?: boolean
  /**
   * The app's words for the confirmation a call of the flow with no dialog around it asks for, when the server wants a
   * recent strong sign-in: its `title`, `why`, and `words` as a `StepUp`'s, such as `{ codeSent: 'We emailed you a code.' }`.
   */
  stepUp?: StepUpWording
  /**
   * A flow that ends by loading the page in full once its last call answered (`reload: true`), as a page that reads what
   * the call changed only as it loads needs, in place of reading the page again; it takes no go step.
   */
  reload?: boolean
  /**
   * A flow whose failure is reported to the app's error tracking (`report: true`), with tags of its own beside the
   * app's, `{ tags: { button: 'open_button' } }`, wherever its button is, as well as shown.
   */
  report?:
    | true
    | {
        /** Tags of its own beside the app's, such as `{ button: 'open_button' }`. */
        tags?: Record<string, string>
        /**
         * Refusals that are no fault to report, by their problem's slug or HTTP status, such as `['unauthenticated',
         * 'trial-ended', '409']`: a failure of one of them is shown, not reported.
         */
        except?: string[]
        /**
         * Contexts the report carries, by name, each of keys and values, such as `{ open: { app: '{{id}}', button:
         * 'app-list' } }`, their `{{field}}` slots filled from the record the flow runs on.
         */
        contexts?: Record<string, Record<string, string>>
      }
}

/**
 * What an input of a named action asks for: a line of `text`, a whole number (`integer`), a number with decimals
 * (`decimal`), a yes or no (`boolean`), a `date`, one of `options` or a record of `resource` (`choice`), a masked `secret`,
 * or a box ticked per item (`checklist`).
 */
export type ActionInputKind = 'text' | 'integer' | 'decimal' | 'boolean' | 'date' | 'choice' | 'secret' | 'checklist'

/** One input of a named action's dialog (`inputs: (i) => [...]`); see [Named actions](docs/website/src/content/docs/reference/ui-config.mdx#actions-that-ask-for-input). */
export type ActionInputModel = {
  /** The input's name: the key of its answer, which the action's `set`, `values` or body names as `{{<name>}}`, and how `when` names it. */
  name: string
  /** What it asks for. */
  kind: ActionInputKind
  /** Its label. */
  label: string
  /** A line under it. */
  help?: string
  /** Whether it must be answered before the action runs; a boolean never must. */
  required: boolean
  /** An AIP-160 condition over the inputs before it, such as `plan = 'pro'`; it shows, and is answered, only while it holds. */
  when?: string
  /** What it holds when the dialog opens. */
  default?: JsonValue
  /** A text that runs over several lines, in a box that grows with it. */
  multiline?: boolean
  /** The most characters a text may have. */
  max?: number
  /** A choice's values, each with its label, in order. */
  options?: Array<{
    /** The value its answer is. */
    value: string
    /** What it reads as. */
    label: string
  }>
  /** The resource a choice picks a record of; its answer is that record's key. */
  resource?: string
  /** A checklist's boxes, the same for every record. */
  items?: string[]
  /**
   * The JSON field of the record that holds a checklist's boxes, as a list of texts, so each record brings its own; for a
   * text, the field of the record whose value it starts with, such as the note saved last time.
   */
  from?: string
  /** A text's draft, kept for the browser tab while the dialog is closed and opened again on the record, until the action ran. */
  draft?: true
}

/** The colour of a status dot in the sidebar. */
export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

/**
 * The fields a sidebar record's mark is read from, each optional: usually reader fields (`.reader()`), worked out on the
 * server for the person reading.
 */
export type NavMarksModel = {
  /** A boolean field: the record's title is drawn bold while it holds. */
  strong?: string
  /** A number field: a badge with it at the end of the row, none at 0. */
  count?: string
  /** A text field added to the record's name for screen readers and its tooltip, such as "3 mentions". */
  label?: string
  /** A field with the user id of the one person the record stands for: the row shows their presence and status. */
  person?: string
}

/** A collapsible list of a few records under the resource's sidebar entry, each with a status dot. */
export type NavRecentModel = {
  /** The field whose value picks each record's dot; without it, each record is its title alone, with no dot. */
  status?: string
  /** Dot colour per status value; values not listed are `neutral`. */
  tones?: Record<string, StatusTone>
  /** Status values whose dot pulses, for states that are in progress; needs `status`. */
  pulse?: string[]
  /** AIP-160 filter choosing the records that qualify, as the list API takes it. */
  filter?: string
  /** AIP-132 order; the list's sort when omitted. */
  orderBy?: string
  /** How many records to show, 1 to 20; 3 when omitted. */
  limit?: number
  /**
   * Marks each record for the person reading, such as bold with a count of unread messages: fields of the record, such
   * as reader fields the server works out for the reader (`NavMarksModel`), which the sidebar's list read selects.
   */
  marks?: NavMarksModel
  /**
   * Says "typing…" beside a record while someone else types in it, wherever the reader is in the app: a record of a
   * channel resource of the app's realtime relay, whose conversation page has `typing`.
   */
  typing?: true
  /**
   * Draws a record bold with the count of its unread messages, from the view's conversation page and its `readPosition`:
   * counted once as the app opens and after the relay reconnects, then kept by the relay's notices without reading.
   */
  unread?: true
  /**
   * What each record's row shows after its title: a tree of layout blocks, written in JSX, drawn once per row with that
   * row's record as `@root`, such as `<Field source="status" label={false} />`. It holds only `Field`, `Show`, `Text`
   * and `Row`, and reads only the record's own fields, which the sidebar's list read selects. The server checks it
   * against the resource when it starts and prunes it for each caller. See
   * [Sidebar](docs/website/src/content/docs/reference/sidebar.md#row-content).
   */
  row?: BlockElementModel
}

/**
 * The record the app opens at `/`: the first that the filter finds in the order given, read with the caller's access, such
 * as a chat's default channel. With no match, the app opens the first sidebar entry.
 */
export type NavStartModel = {
  /** AIP-160 filter choosing the record, as the list API takes it, such as `name = "general"`. */
  filter: string
  /** AIP-132 order, when more than one may match; the list's sort when omitted. */
  orderBy?: string
}

/** Where a resource sits in the sidebar (`.nav(...)`); see [Sidebar](docs/website/src/content/docs/reference/sidebar.md). */
export type NavModel = {
  /** Hide the resource from the sidebar, for line or link tables. */
  hidden?: boolean
  /** Show the entry only to whoever the list offers New, for a list that is there to make records, such as the tables users add. */
  creatorsOnly?: true
  /** The sidebar group it sits in; its database schema when omitted. */
  group?: string
  /** Where it sorts within its group. */
  order?: number
  /** A few of its records listed under its entry. */
  recent?: NavRecentModel
  /** The record the app opens at `/`, when the entry comes first of those that name one and a record matches. */
  start?: NavStartModel
  /**
   * `current`: the entry opens the list on the caller's own tenant, and its recent records are that tenant's, for a
   * resource whose lists read across tenants (`.tenant(pick, { across })`). `/meta` writes it into the list's opening
   * filter and the recent records' filter as `tenantField = "<tenant>"`, which the person can clear or change.
   */
  tenant?: 'current'
  /**
   * A link under the entry to the resource's create form (its create page when the view has one), for whoever may
   * create; `true` reads "New <singular>", `{ label }` its own text.
   */
  create?:
    | true
    | {
        /** The link's text, in place of "New <singular>". */
        label: string
      }
}

/** An entry in the menu under the signed-in user, at the bottom of the sidebar. */
export type UserMenuItemModel =
  | {
      /** Opens a resource's list. */
      kind: 'resource'
      /** The resource, which leaves the sidebar. */
      resource: string
      /** The entry's label; the view's plural name when omitted. */
      label?: string
      /** The entry's icon; the resource's sidebar icon when omitted. */
      icon?: string
    }
  | {
      /** Opens a composed page. */
      kind: 'page'
      /** The page, which leaves the sidebar. */
      page: string
      /** The entry's label; the page's title when omitted. */
      label?: string
      /** The entry's icon. */
      icon?: string
    }
  | {
      /** Opens an address outside the admin in a new tab. */
      kind: 'link'
      /** The entry's label. */
      label: string
      /** The address: `https:`, `http:` or `mailto:`. */
      href: string
      /** The entry's icon; `external-link` when omitted. */
      icon?: string
    }

/** The menu under the signed-in user (`userMenu(...)`); see [User menu](docs/website/src/content/docs/reference/user-menu.md). */
export type UserMenuModel = {
  /** Its entries, in order, before the built-in account pages and "Sign out". */
  items: UserMenuItemModel[]
}

/** A tab of a bottom bar on phones: icon above an explicit label. */
export type BottomBarItemModel =
  | {
      /** Opens a resource's list. */
      kind: 'resource'
      /** The resource. */
      resource: string
      /** The tab's label. */
      label: string
      /** The tab's icon; the resource's sidebar icon when omitted. */
      icon?: string
    }
  | {
      /** Opens a composed page. */
      kind: 'page'
      /** The page. */
      page: string
      /** The tab's label. */
      label: string
      /** The tab's icon; the page's own when omitted. */
      icon?: string
    }
  | {
      /** Opens an address outside the admin in a new tab. */
      kind: 'link'
      /** The tab's label. */
      label: string
      /** The address: `https:`, `http:` or `mailto:`. */
      href: string
      /** The tab's icon. */
      icon?: string
    }
  | {
      /**
       * Opens the app's search, which then leaves the top bar. On iOS, with the native tab bar, it is the system's own
       * search beside the tabs rather than one of them.
       */
      kind: 'search'
      /** The tab's label; "Search" in the app's language when omitted. */
      label?: string
    }

/**
 * A bottom bar for the users holding one of `roles`; `label` names it in the role view switcher. See
 * [Bottom bar](docs/website/src/content/docs/reference/bottom-bar.md).
 */
export type BottomBarModel = {
  /** The bar's name, where someone with several switches between them. */
  label: string
  /** The roles that get the bar; a role belongs to one bar. */
  roles: string[]
  /** Its tabs, in order, at most four before "More", and search once. */
  items: BottomBarItemModel[]
}

/**
 * The title replaces `title` in search results; `subtitle` is the second line unless the search matched another search
 * field, which then shows instead. Without a subtitle, the first search field not in the title is the default.
 */
export type SearchResultModel = {
  /** Fields joined by spaces into the result's bold line; the view's `title` when omitted. */
  title?: string[]
  /** The field on the line under it. */
  subtitle?: string
}

/**
 * A record's title derived for the person reading it, in place of the stored title: a reader field the server works
 * out. Presentation only: it is no filter or sort key. `unreadable` marks one the caller cannot read, which then titles
 * by the key.
 */
export type TitleFromModel =
  | {
      /** The reader field whose value is the title. */
      reader: string
      /** The reader field alone, which every request that titles a record asks for. */
      fields: string[]
      /**
       * The field of user ids the built-in reader field names the record after, the members other than the reader,
       * for a conversation page's `members` or `.titleFrom('members', ...)`; the server adds that reader field itself.
       */
      members?: string
      /** Never set on a title the caller can read. */
      unreadable?: undefined
    }
  | {
      /** None: `/meta` names no field to a caller who cannot read the reader field, whose records it titles by key. */
      fields: []
      /** Marks a title the caller cannot read. */
      unreadable: true
    }

/**
 * How the admin shows a resource: its names, list, filters, record page and actions, built by `view(...)` and sent to
 * each user in `/meta` without what they cannot see. See [Views](docs/website/src/content/docs/reference/ui-config.mdx).
 */
export type ViewModel = {
  /** The resource it shows. */
  resource: string
  /** Shown only to users with one of these roles; a view without roles is the default. */
  roles?: string[]
  /** Field used as the record's display title in breadcrumbs, relation links and search results. */
  title?: string
  /** A title derived per reader in place of `title`, from a reader field (see `TitleFromModel`). */
  titleFrom?: TitleFromModel
  /** A record in the global search: a title of one or more fields joined by spaces, over a subtitle field by default. */
  searchResult?: SearchResultModel
  /** Where the resource sits in the sidebar. */
  nav?: NavModel
  /** What one record and several are called, such as "Repair" and "Repairs"; the resource's name in words when omitted. */
  names?: {
    /** One record's name, as in "New repair". */
    singular: string
    /** The records' name, as in the sidebar. */
    plural: string
  }
  /** The resource's icon in the admin's sidebar, bottom bar and user menu, a table when it names none or one the admin does not know. */
  icon?: string
  /** A line under the list's title. */
  help?: string
  /** Hints per field, by field name. */
  fields: Record<string, FieldViewModel>
  /** The list page; the resource's first six fields as columns when omitted. */
  list?: ListModel
  /** The filter widgets above the list, in order. */
  filters: FilterWidgetModel[]
  /** The record page's items, in order; one section of every field when empty. */
  layout: LayoutItemModel[]
  /** Include the standard Details, History and Comments before the declared items. */
  defaultLayout?: true
  /** A chart of records over time above the list. */
  chart?: ChartModel
  /** How the record page opens: as its form, a read view or a locked form; as its form when omitted. */
  recordMode?: RecordMode
  /** How the record page draws its tabs: `pills`, the default, side by side in a box, or `underline`, words over a rule. */
  tabStrip?: 'pills' | 'underline'
  /** When the help lines of its fields and sections show, unless their own `helpWhen` says; always when omitted. */
  helpWhen?: HelpWhen
  /** How the record page shows that a save went through. */
  saveFeedback?: SaveFeedback
  /** How wide the standard record page is; a centred column when omitted. */
  recordWidth?: PageWidth
  /** The field shown as a badge beside the record page's title; an enum `status` field when omitted. */
  titleBadge?: string
  /** The named actions of its records. */
  actions: ActionModel[]
  /** The relation field whose records the list page shows instead of this resource's rows, in their own view's list. */
  listOf?: string
  /** What a visitor who is not signed in is told in place of the list, and by a favorite or "Save search" button that saves here. */
  signIn?: SignInPromptModel
  /** The list page's button that saves its filter as a search of the user's own. */
  saveSearch?: SaveSearchModel
  /**
   * Whether the list page offers Import, which creates or updates records from an .xlsx, CSV or JSON file; it does when
   * omitted. `table` makes it a new table users add from the file, with its fields and records.
   */
  import?: boolean | 'table'
  /** The list page shows the user's saved searches of another resource, each with what it finds, instead of rows. */
  searchesOf?: SearchesOfModel
  /** Whether the list page offers Export, and the most rows a file holds; offered without a limit when omitted. */
  export?: false | ExportModel
  /** The page that creates the resource's records, in place of the create form. */
  create?: CreateModel
  /**
   * The create form at `/<resource>/new` as a tree rooted in a `CreatePage` block (`.createPage(tree)`), its fields drawn
   * by `FieldInput`s. A `CreatePage` with no children draws the default form; the server fills that in as it starts, and
   * serves the default to a view without one, so `/meta` always holds the form the caller sees.
   */
  createPage?: BlockElementModel
  /** What the whole record page is in place of the standard one: a focus page, a frame or the record's conversation. */
  record?: RecordPageModel
  /** The addresses a record's page may open in its place, in order: the first whose `{{field}}`s all have a value in the record, filled with them. */
  recordOpens?: AppAddress[]
  /** The condition on the record's own fields under which its page opens `recordOpens`; always without it. */
  recordOpensWhen?: string
  /** Its create address opens this in place of the form (`.createOpens(...)`). */
  createOpens?: AppAddress
  /** Edit on a record opens this in place of its form (`.editOpens(...)`). */
  editOpens?: AppAddress
  /** Other lists of the resource, each with its own sidebar entry and address. */
  lists?: NamedListModel[]
  /**
   * A tree of layout blocks for its list page: a `ListPage` root and the list's blocks inside it. The server checks it
   * as it starts; `/meta` serves it, pruned for each caller.
   */
  listPage?: BlockElementModel
  /**
   * A tree of layout blocks for its standard record page: a `RecordPage` root and the record page's blocks inside it.
   * The server checks it as it starts; `/meta` serves it, pruned for each caller.
   */
  recordPage?: BlockElementModel
}

/**
 * Another list of a view's resource (`.namedList(...)`), with its own sidebar entry at `/<resource>?list=<name>`: its
 * own names, list, filter widgets and chart in place of the view's. Its records open at the resource's own address.
 */
export type NamedListModel = {
  /** Its address, `?list=<name>`: lowercase letters, digits, `-` and `_`, unique in its view. */
  name: string
  /** What its records are called; `plural` is its sidebar entry and title. */
  names: {
    /** One record's name, as in "New repair". */
    singular: string
    /** The records' name, as its sidebar entry and title. */
    plural: string
  }
  /** Where it sits in the sidebar, and the `recent` records under it. */
  nav?: NavModel
  /** A line under its title. */
  help?: string
  /** Its list; the resource's first six fields as columns when omitted. */
  list?: ListModel
  /** Its filter widgets, in order. */
  filters: FilterWidgetModel[]
  /** Its chart. */
  chart?: ChartModel
}

/** How the resource's records are created (`.create(...)`): a page of the app's own. */
export type CreateModel = {
  /** The composed page shown at `/<resource>/new`, which the list's New button opens. */
  page: string
}

/**
 * The record page as something else than the form (`.record(...)`): a focus page whose surface is one field, drawn by
 * its field type and saved by the framework; a focus page drawn from a tree of blocks; a frame element of the record,
 * filling the page; or the record's conversation, filling the content area.
 */
export type RecordPageModel =
  | {
      /** The field the page's surface draws. */
      surface: string
    }
  | {
      /** A focus page drawn from a tree of blocks, rooted in a `FocusPage`. */
      focus: true
      /** The tree: the surface, and the parts that fill the bar, the notice and the panels. */
      tree: BlockElementModel
      /** The reads that draw `tree`, as the server plans them for each caller: `@protobase/layout`'s `ReadPlan`. */
      reads?: unknown
    }
  | {
      /** A frame element of the record, filling the page: the element, rooted in the frame, with its fallback. */
      frame: true
      /** The frame's element. */
      tree: BlockElementModel
      /** The reads that draw `tree`, as the server plans them for each caller: `@protobase/layout`'s `ReadPlan`. */
      reads?: unknown
    }
  | {
      /** The record's conversation, its whole page. */
      conversation: ConversationPageModel
    }

/**
 * A record page that is the record's conversation (`.record({ conversation })`): a header, the messages that point at
 * the record, and a box that sends one. Its message fields name fields of `resource`; `subtitle` and `members` name
 * fields of the record.
 */
export type ConversationPageModel = {
  /** The message resource. */
  resource: string
  /** The filterable relation of `resource` that holds this record's key, which each message sent gets too. */
  field: string
  /** Who wrote each message: a relation, named as the record it points at, or a text field of user ids, named after the organization's members. */
  sender: string
  /** When each message was sent: a date or timestamp field the API can sort by. */
  time: string
  /** The message itself: a text field. */
  text: string
  /** When the message was last changed, a date or timestamp field, empty for one never changed: a changed one says "(edited)". */
  edited?: string
  /** The user ids a message mentions, a JSON field: `@` in the box lists the organization's members, and each pick lands here. */
  mentions?: string
  /** Named groups `@` lists above the members, such as `@channel`, kept in a JSON field of their keys. */
  mentionGroups?: MentionGroupsModel
  /** A text field of the record shown beside its title in the header, such as a channel's topic. */
  subtitle?: string
  /** A JSON field of the record holding user ids: the header names the people other than the reader, with their status, in place of the title. */
  members?: string
  /** Where each reader's read position in the record is kept: the conversation opens on a "New messages" line and moves it as they read to the end. */
  readPosition?: ReadPositionModel
  /**
   * Where each reader's mark of the record and its newest message are kept, which the sidebar follows over live queries
   * instead of counting messages: bold while it is unread, with the count of mentions.
   */
  unreads?: UnreadsModel
  /**
   * Where each reader's own notification setting for the record is kept, which a bell in the header sets: a level, a
   * mute, or both. The sidebar draws a muted record dimmed. Who gets told stays the app's own.
   */
  notifications?: NotificationSettingModel
  /** Emoji reactions under each message, kept in a resource of their own. */
  reactions?: ReactionsModel
  /** The author changes their message's text and mentions in place, as the resource's update access allows. */
  edit?: boolean
  /**
   * Anyone the resource's delete access allows deletes a message, after confirming: `true`, or `{ unless }`, a condition
   * on the message's own fields that keeps it, such as `reply_count > 0`.
   */
  delete?:
    | boolean
    | {
        /** A condition on the message's own fields that keeps it from being deleted, such as `reply_count > 0`. */
        unless: string
      }
  /** Replies in a thread under a message, shown in a panel beside the conversation rather than in it. */
  thread?: ConversationThreadModel
  /** Files a message carries, kept in a resource of their own: picked, pasted or dropped in the box and shown under the message. */
  attachments?: AttachmentsModel
  /** The tool calls drawn between the messages in time order, such as those of a bot in the conversation, as a thread's `calls` draws them. */
  calls?: RecordToolCallsModel
  /** Cards with buttons under a message, kept in a resource of their own, such as a bot's suggestion a person confirms. */
  cards?: MessageCardsModel
  /**
   * The record's call, by the name of the API function that admits people to it with `calls.join`: the header shows
   * Start call, or the call going on with Join, and the page that joins it (`?call=join`) shows the call beside the
   * messages. The page opens the function's socket with the record's key as `key`, `/api/functions/<call>?key=<key>`.
   */
  call?: string
  /** The hint in the empty box; each `{{field}}` fills from the record, such as `'Message #{{name}}'`. */
  placeholder?: string
  /** What the conversation says while it has no messages; each `{{field}}` fills from the record. */
  empty?: string
  /**
   * Says who else types, above the box, and tells the others while the reader types: `typing` events on the record's
   * channel of the app's realtime relay, which declares them.
   */
  typing?: true
}

/**
 * Where a record's conversation keeps what the sidebar marks it by, without counting messages: each reader's own mark
 * of it, which only the reader reads, one record per reader and record, and, with `latest`, the key of its newest
 * message, one record per record. The sidebar follows the reader's marks as one live query, and the newest messages of
 * the records they read as another, which hears at most once a second while the tab shows.
 */
export type UnreadsModel = {
  /** The readers' marks' resource, a live one, such as one the database keeps as messages come and read positions move. */
  resource: string
  /** The relation of `resource` that holds the record's key. */
  field: string
  /** The field of `resource` with the key of the newest message the reader read, empty before they read any. */
  lastRead: string
  /** The integer field of `resource` that counts the messages since that mention the reader. */
  mentions: string
  /**
   * The live resource that keeps the key of each record's newest message: its relation `field` to the record and its
   * field `message`. A record is unread while its newest message is past the reader's `lastRead`. Without it, a record
   * is unread while it has mentions, as a direct message whose every message counts as one.
   */
  latest?: {
    /** The live resource of the records' newest messages, one record per record. */
    resource: string
    /** Its relation field to the record. */
    field: string
    /** Its field with the key of the record's newest message. */
    message: string
  }
}

/**
 * The resource that keeps how far each reader has read a record's conversation: one record per reader and record, its
 * `.author()` the reader, `field` a relation to the record and `message` the key of the newest message they read.
 */
export type ReadPositionModel = {
  /** The read position resource, which has an `.author()` field. */
  resource: string
  /** The relation of `resource` that holds the record's key. */
  field: string
  /** The integer field that holds the key of the newest message read; the message resource's key is one integer column. */
  message: string
}

/**
 * The resource that keeps each reader's own notification setting for a record: one record per reader and record, which
 * its table keeps unique, its `.author()` the reader and `field` a relation to the record, holding a `level`, a `muted`
 * flag, or both, each with a default or nullable when both are named. The app reads these records to decide whom it
 * tells of a message.
 */
export type NotificationSettingModel = {
  /** The setting resource, which has an `.author()` field. */
  resource: string
  /** The relation of `resource` that holds the record's key. */
  field: string
  /** An enum field whose values, in their order, are the levels offered, named by their `valueLabels` in the resource's view. */
  level?: string
  /** A boolean field: true mutes the record, which the sidebar then draws dimmed and never bold. */
  muted?: string
}

/** Named groups a message mentions, such as `@channel`, which the app resolves to people itself. */
export type MentionGroupsModel = {
  /** The JSON field of the message resource the keys of the groups a message mentions go in, such as `["channel"]`. */
  field: string
  /** The groups `@` lists above the members, in their order. */
  groups: MentionGroupModel[]
}

/** A group a message mentions by `@` and its key, such as `@here`. */
export type MentionGroupModel = {
  /** The group's key, letters, digits, `_` and `-`: written as `@key` in the text and stored in the field. */
  key: string
  /** What the list says beside it, such as `Notify everyone online`. */
  label: string
}

/**
 * The reactions under a conversation's messages: one record per person, message and emoji, its `user` the person who
 * reacted, set by the server, such as the resource's `.author()`.
 */
export type ReactionsModel = {
  /** The reaction resource. */
  resource: string
  /** The filterable relation of `resource` to the message reacted to. */
  field: string
  /** The text field of the user id of the person who reacted. */
  user: string
  /** The enum field of the emoji; its values, in their order, are the set offered. */
  emoji: string
  /** Each value of `emoji` as it is drawn (`symbol`) and named (`name`), such as `{ thumbs_up: { symbol: '👍', name: 'Thumbs up' } }`. */
  labels: Record<
    string,
    {
      /** The emoji as it is drawn, such as `👍`. */
      symbol: string
      /** The emoji's name, such as `Thumbs up`, which its button's label and tooltip use. */
      name: string
    }
  >
}

/**
 * The files under a conversation's messages: one record per file, pointing at its message, written together with the
 * message and deleted before it.
 */
export type AttachmentsModel = {
  /** The attachment resource. */
  resource: string
  /** The filterable relation of `resource` to the message the file is in. */
  field: string
  /** The file field, whose value gives the file's name, type, size and signed link, and whose `maxSize` the box checks before uploading. */
  file: string
  /** The integer field of an image's width in pixels, such as one `.derive()` fills with `imageSize('width')`. */
  width?: string
  /** The integer field of an image's height in pixels. */
  height?: string
}

/**
 * The cards under a conversation's messages: one record per card, pointing at its message, drawn under its title as its
 * resource's view gives it. A button runs one of that view's actions on the card's record as the person who presses it,
 * so the fields the action changes show its outcome.
 */
export type MessageCardsModel = {
  /** The card resource. */
  resource: string
  /** The filterable relation of `resource` to the message the card is under. */
  field: string
  /** The fields a card shows under their labels, in order, also through relations; one without a value is left off. */
  fields?: string[]
  /** An enum field whose value, in its `.valueColors()`, colours the card's left edge; its value shows first unless `fields` places it. */
  tone?: string
  /** The named actions of the card resource's view each card has a button for, in order, shown while the action's `when` holds. */
  actions?: string[]
}

/** Threads under a conversation's messages: a reply points at the thread's first message, which counts its replies. */
export type ConversationThreadModel = {
  /** The filterable relation of the message resource to itself that holds a reply's first message, empty for a message of the conversation. */
  field: string
  /** The integer field of a first message holding its number of replies. */
  count: string
  /** The date or timestamp field of a first message holding when its last reply came. */
  last: string
}

/** The list page's Export (`.export(...)`): how many rows a file may hold. */
export type ExportModel = {
  /** The most rows one file holds; the rows after them are left out, and the export says so. */
  maxRows?: number
}

/** Where a part of a filter or order stands in its text, as character offsets. */
export type Span = {
  /** The offset of its first character. */
  start: number
  /** The offset after its last character. */
  end: number
}

/** A field named in a filter or order, as written: its name, or a path through relations (`customer.name`). */
export type FieldPath = {
  /** A field path. */
  kind: 'field'
  /** The names along the path, the field's own last. */
  path: string[]
  /** Where it stands in the text. */
  span: Span
}

/** The unit of a duration: seconds, minutes, hours, days or weeks. */
export type DurationUnit = 's' | 'm' | 'h' | 'd' | 'w'

/** A length of time in a filter, such as `7d`. */
export type DurationLiteral = {
  /** A duration. */
  kind: 'duration'
  /** How many units. */
  amount: number
  /** The unit. */
  unit: DurationUnit
  /** Where it stands in the filter text. */
  span: Span
}

/** A value written in a filter: text, a number, `true` or `false`, a duration or a timestamp. */
export type Literal =
  | {
      /** Quoted text. */
      kind: 'string'
      /** The text, unescaped. */
      value: string
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** A number. */
      kind: 'number'
      /** The number. */
      value: number
      /** The number as written, which keeps digits a `number` cannot hold, as for `bigint` and `decimal` fields. */
      raw: string
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `true` or `false`. */
      kind: 'boolean'
      /** The value. */
      value: boolean
      /** Where it stands in the filter text. */
      span: Span
    }
  | DurationLiteral
  | {
      /** An RFC 3339 timestamp. */
      kind: 'timestamp'
      /** The timestamp as written. */
      value: string
      /** Where it stands in the filter text. */
      span: Span
    }

/** `now()` in a filter, the moment the filter runs, with an optional offset such as `now() - 7d`. */
export type NowValue = {
  /** The current time. */
  kind: 'now'
  /** A duration added or taken off. */
  offset?: {
    /** Whether the duration is added or taken off. */
    sign: '+' | '-'
    /** The duration. */
    duration: DurationLiteral
  }
  /** Where it stands in the filter text. */
  span: Span
}

/**
 * `{{name}}` in a lookup's filter (`.lookup()`): the value of the field `name` of the record the lookup is read for,
 * compared as a column of the same query. No other filter holds one.
 */
export type RowValue = {
  /** A field of the record read. */
  kind: 'row'
  /** The field's name. */
  field: string
  /** Where it stands in the filter text. */
  span: Span
}

/** What a field is compared with in a filter: a written value, `now()`, or in a lookup's filter a field of the record read. */
export type FilterValue = Literal | NowValue | RowValue

/** A comparison in a filter. */
export type CompareOp = '=' | '!=' | '<' | '<=' | '>' | '>='

/**
 * A filter's syntax tree: AIP-160 with the functions the API adds (`search`, `similar`, `regex`, `isNull`, `in`); see
 * [Filters](docs/website/src/content/docs/reference/api.md#filters). `F` is how a field is represented: a `FieldPath` when
 * parsed (`FilterExpr`), a `FieldModel` once checked (`CheckedFilter`). `Extra` is what only one of them holds.
 */
export type FilterOf<F, Extra = never> =
  | {
      /** Every one of `args` holds (`AND`). */
      kind: 'and'
      /** The filters joined. */
      args: FilterOf<F, Extra>[]
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** One of `args` holds (`OR`). */
      kind: 'or'
      /** The filters joined. */
      args: FilterOf<F, Extra>[]
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `arg` does not hold (`NOT`, `-`). */
      kind: 'not'
      /** The filter negated. */
      arg: FilterOf<F, Extra>
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** A comparison of a field with a value. */
      kind: 'compare'
      /** The comparison. */
      op: CompareOp
      /** The field compared. */
      field: F
      /** What it is compared with. */
      value: FilterValue
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `field:value`: a JSON field holds the value as a key or element. */
      kind: 'has'
      /** The field. */
      field: F
      /** The value it holds. */
      value: Literal
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `field:*`: the field has a value. */
      kind: 'present'
      /** The field. */
      field: F
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `in(field, v, ...)`: the field equals one of the values. */
      kind: 'in'
      /** The field. */
      field: F
      /** The values. */
      values: Literal[]
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `search("text")` or bare words: every word appears in one of the resource's search fields. */
      kind: 'search'
      /** The text searched for. */
      text: string
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `similar(field, "text")`: the field is like the text, by pg_trgm similarity. */
      kind: 'similar'
      /** The field. */
      field: F
      /** The text it is compared with. */
      text: string
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `regex(field, "pattern")`: the field matches the regular expression. */
      kind: 'regex'
      /** The field. */
      field: F
      /** The regular expression. */
      pattern: string
      /** Where it stands in the filter text. */
      span: Span
    }
  | {
      /** `isNull(field)`: the field has no value. */
      kind: 'isNull'
      /** The field. */
      field: F
      /** Where it stands in the filter text. */
      span: Span
    }
  | Extra

/**
 * `related(field, resource.key, (filter), "order_by", limit, "page_token")`: the field holds the `key` of a record of
 * `resource` the caller may list that meets the filter, among the page of them the order, limit and token select; a
 * JSON `key` holds a list of such keys. A list-style read of the API resolves it, so a parsed filter may hold it and a
 * checked one never does.
 */
export type RelatedFilter = {
  /** Which filter this is. */
  kind: 'related'
  /** The field of this resource that is matched. */
  field: FieldPath
  /** The resource read. */
  resource: string
  /** Its field whose values `field` is matched against. */
  key: string
  /** What its records must meet; every record the caller may list without one. */
  filter?: FilterExpr
  /** The order its records are read in, as a list's `order_by`; empty for the list's default. */
  orderBy?: string
  /** How many of them are read in that order, as a list's `page_size`; all without one. */
  limit?: number
  /** The page of them to read, a `next_page_token` of the list of `resource` with the same filter and order. */
  pageToken?: string
  /** Where it stands in the filter text. */
  span: Span
}

/** What the session says of the person reading, which a filter names as `@user.<name>`. */
export type ReaderName = 'id' | 'roles' | 'organization_id'

/**
 * `field = @user.id`, any comparison of a field with `@user.id` or `@user.organization_id`, or `in(field, @user.roles)`:
 * the field compared with what the session says of the person reading. The server fills it in from the session before it
 * checks the filter (`fillReader`), so a parsed filter may hold it and a checked one never does.
 */
export type ReaderFilter = {
  /** Which filter this is. */
  kind: 'reader'
  /** The comparison, or `in` for one of a list. */
  op: CompareOp | 'in'
  /** The field compared. */
  field: FieldPath
  /** What the session says that it is compared with. */
  name: ReaderName
  /** Where it stands in the filter text. */
  span: Span
}

/** A filter as parsed, its fields as written (`parseFilter`). */
export type FilterExpr = FilterOf<FieldPath, RelatedFilter | ReaderFilter>

/** A filter checked against a resource, its fields resolved to the resource's (`checkFilter`). */
export type CheckedFilter = FilterOf<FieldModel>

/** Why a filter or order could not be parsed or checked, as `FilterError.code` names it. */
export type FilterErrorCode =
  | 'unexpected-character'
  | 'unterminated-string'
  | 'invalid-escape'
  | 'invalid-number'
  | 'invalid-timestamp'
  | 'unexpected-token'
  | 'expected-token'
  | 'unknown-function'
  | 'invalid-arguments'
  | 'unsupported'
  | 'too-deep'
  | 'unknown-field'
  | 'not-filterable'
  | 'not-sortable'
  | 'unsupported-traversal'
  | 'invalid-value'
  | 'operator-not-allowed'
  | 'wildcard-not-allowed'
  | 'invalid-unicode'
  | 'too-long'
  | 'invalid-traversal'
  | 'wrong-arity'
  | 'wrong-argument'
  | 'not-boolean'
  | 'expected-field'
  | 'no-search-fields'

/** A problem with a filter or order, where it is and how to fix it. */
export type FilterError = {
  /** What kind of problem it is. */
  code: FilterErrorCode
  /** What is wrong. */
  message: string
  /** How to fix it. */
  hint: string
  /** Where it stands in the text. */
  span: Span
}

/** One field of an AIP-132 order, as parsed (`parseOrderBy`). */
export type OrderByItem = {
  /** The field, as written. */
  path: FieldPath
  /** Its direction. */
  direction: 'asc' | 'desc'
  /** Where it stands in the order text. */
  span: Span
}

/** The app's words for a step-up confirmation, each in place of Protobase's: its title, why it asks, and its other words by name. */
export type StepUpWording = {
  /** Its title, such as `Confirm it's you`. */
  title?: string
  /** Why it asks, such as `This is good for 15 minutes.` */
  why?: string
  /** Its other words by name, as a `StepUp` block's `words` names them, such as `emailNewCode: 'Send another'`. */
  words?: Readonly<Record<string, string>>
  /** `line`: one plain line, its title alone, in place of a named box with a why line. */
  look?: 'line'
  /** `first`: Send another right after the line that a code was sent, before the code. */
  resend?: 'first'
  /** `false`: no emailed confirmation code is offered, so an account without a passkey or an authenticator is asked nothing. */
  byEmail?: false
}
