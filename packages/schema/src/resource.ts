import { z } from 'zod'
import { checkActionLabels, type ActionCapability } from './access/capability'
import type { FieldAccess } from './access/types'
import { eventHelpers, type EventHelpers, type EventSpec } from './events/event-helpers'
import { eventMatches } from './events/event-models'
import type { ComputedReveal } from './computed/computed-reveal'
import type { BucketFields, BucketMeasuresInput, BucketsSpec } from './buckets/buckets'
import type { BucketMeasure } from './buckets/buckets-model'
import { bucketsState } from './buckets/buckets-of'
import type { CheckModel, ParentAccess, PositionAfterModel, ResourceModel, SearchMatch } from './model'
import type { DerivedModel, DerivedTarget } from './derived/derived-model'
import type { Effect } from './effects/effect-types'
import type { SyncDefinition, SyncSource, SyncSpec } from './sync/sync-types'
import type { AnyField, Field } from './field'
import type { ReaderCompute, ReaderDefinition, ReaderSpec } from './reader/reader-types'
import { buildResourceModel, effectsOf, ignoredColumns, type ResourceState } from './resource-model'
import type { Access, Issue, KeyRefs, RecordOf } from './resource-types'
import type { Preparer } from './prepare'
import { createRefs, type FieldRefs, type FieldsInput, type Ref } from './refs'

/** A field picked for search, with how it matches. */
export type SearchRef = Ref & {
  /** How it matches when not by containing the words; see {@link SearchMatch}. */
  readonly match?: SearchMatch
}

/** A field picked for search; `digitsEnd()` matches only the end of its digits, ignoring spaces, `+` and dashes. */
export type SearchRefs<F> = {
  readonly [K in keyof FieldRefs<F>]: FieldRefs<F>[K] & {
    /** Matches only the end of the field's digits, ignoring spaces, `+` and dashes, for phone numbers. */
    digitsEnd(): SearchRef
  }
}

/** How `.tenant()` separates tenants. */
export type TenantOptions = {
  /**
   * `memberships`: lists also read every other tenant the caller is a member of, each with the caller's role there,
   * so the tenant field works as a filter across them. A record's own reads and every write stay in the caller's tenant.
   */
  across?: 'memberships'
}

/** A rule over a whole record for `.validate()`: the issues it finds, or `undefined` when there are none. */
export type Validator<F> = (record: RecordOf<F>) => Issue<F>[] | undefined

/** Where a derived value goes and what it reads (`.derived()`). */
export type DerivedSpec<F> = {
  /** A read-only field of the record, or a field of another resource's record of the same key. */
  into?: ((r: FieldRefs<F>) => Ref) | DerivedTarget
  /** The job enqueued with `{ resource, key, value }` each time the value changes. */
  job?: string
  /** The other resources the compute function reads; their changes are captured. */
  reads?: string[]
  /** `false` analyses none of its queries: only the dependencies it names and its clock count. */
  track?: boolean
}

/**
 * A resource as `resource(name)` builds it. Every method returns a new builder, so a resource is one chain. See
 * [resource()](docs/website/src/content/docs/reference/data-config.mdx#resource).
 */
export class ResourceBuilder<F extends FieldsInput = {}, K = never, N extends string = string, A extends string = string> {
  /** The name, for the compiler only, which typed layouts read to know a resource by its name; never set. */
  declare readonly $name: N
  /** The fields, for the compiler only, which {@link InferRecord} reads; never set. */
  declare readonly $fields: F
  /** The fields of the key, for the compiler only, which {@link RecordKey} reads; never set. */
  declare readonly $key: K

  /** @internal */
  constructor(
    /** @internal */
    readonly state: ResourceState,
    /** @internal */
    readonly validators: readonly Validator<F>[] = [],
    /** @internal */
    readonly accessRules: Access<F> = {},
    /** @internal */
    readonly computedReveals: Readonly<Record<string, ComputedReveal<RecordOf<F>>>> = {},
    /** @internal */
    readonly preparers: readonly Preparer<RecordOf<F>>[] = [],
  ) {}

  /** The table, with or without its schema: `'shop.repairs'` or `'repairs'`. Required. */
  table(table: string) {
    return this.next({ table })
  }

  /**
   * The columns, by field name, each built with `f`. `name: null` ignores a column on purpose. The column is the
   * snake_case of the name unless `.column()` says otherwise. Required, and called before the methods that pick fields.
   */
  fields<const Next extends FieldsInput>(fields: Next) {
    return new ResourceBuilder<Next, never, N, A>({ ...this.state, fields })
  }

  /** @internal Keeps the original checks, access policy and prepare hooks when composing extra fields. */
  withAddedFields(fields: FieldsInput) {
    return this.next({ fields: { ...this.state.fields, ...fields } })
  }

  /**
   * Makes it a time rollup of `source`: one row per hour or day, in UTC, of `time`, and per value of the `by` fields,
   * with the count of records as `events` and each measure as `<field>_sum` or `<field>_max`. Sets the fields, the key
   * `id` and the source's tenant; `protobase migration` writes its table, indexes and refresh
   * function. Only the database writes its rows. See
   * [Time rollups](docs/website/src/content/docs/reference/data-config.mdx#time-rollups).
   *
   * @example
   * ```ts
   * resource('readings_hourly').table('readings_hourly').bucketsOf(readings, {
   *   time: (r) => r.taken_at, every: 'hour', by: (r) => [r.device_id], measures: { watts: ['sum', 'max'] }, late: '2 hours',
   * })
   * ```
   */
  bucketsOf<S extends FieldsInput, const B extends readonly Ref[], const M extends BucketMeasuresInput<S> = {}>(
    source: ResourceBuilder<S, unknown>,
    spec: BucketsSpec<S, B, M>,
  ) {
    const refs = createRefs<FieldRefs<S>>((name) => ({ name }), source.knownFields())
    const measures = Object.fromEntries(Object.entries(spec.measures ?? {}).map(([field, fns]) => [field, [...(fns as readonly string[])]]))
    const state = bucketsState(this.state.name, { model: source.toModel(), fields: source.state.fields ?? {} }, {
      from: source.state.name,
      time: spec.time(refs).name,
      every: spec.every,
      by: spec.by(refs).map((ref) => ref.name),
      measures: measures as Record<string, BucketMeasure[]>,
      late: spec.late,
    })
    return new ResourceBuilder<BucketFields<S, B, M>, Ref<'id', string>, typeof this.$name, A>({ ...this.state, ...state })
  }

  /** The key: one field, or a list for a key of several columns (`(r) => [r.order_id, r.line_no]`). Required. */
  primaryKey<const P extends KeyRefs>(pick: (r: FieldRefs<F>) => P) {
    const picked = pick(this.refs())
    const refs: readonly Ref[] = Array.isArray(picked) ? picked : [picked]
    return new ResourceBuilder<F, P, typeof this.$name, A>(
      { ...this.state, primaryKey: refs.map((ref) => ref.name) },
      this.validators,
      this.accessRules,
      this.computedReveals,
      this.preparers,
    )
  }

  /**
   * A nullable timestamp or date that marks a record deleted: deleting sets it, lists leave such rows out and
   * `:undelete` clears it.
   */
  softDelete(pick: (r: FieldRefs<F>) => Ref) {
    return this.next({ softDelete: pick(this.refs()).name })
  }

  /**
   * The field that separates tenants: every query is limited to the caller's tenant, creates set it, and a request body
   * may not. With `across: 'memberships'`, its lists also read the other tenants the caller is a member of, each as the
   * caller's role there allows; see [Lists across organizations](docs/website/src/content/docs/reference/access.mdx#lists-across-organizations).
   */
  tenant(pick: (r: FieldRefs<F>) => Ref, options: TenantOptions = {}) {
    return this.next({ tenant: pick(this.refs()).name, ...(options.across && { tenantAcross: options.across }) })
  }

  /**
   * Fields matched by `search("...")` and bare words in filters. Authoritative over the UI's list search defaults.
   * `r.phone.digitsEnd()` matches only the end of the field's digits, for phone numbers.
   */
  search(pick: (r: SearchRefs<F>) => SearchRef[]) {
    const refs = createRefs<SearchRefs<F>>((name) => ({ name, digitsEnd: () => ({ name, match: 'digitsEnd' }) }), this.knownFields())
    const picked = pick(refs)
    const searchMatch = Object.fromEntries(picked.flatMap((ref) => (ref.match ? [[ref.name, ref.match]] : [])))
    return this.next({ search: picked.map((ref) => ref.name), searchMatch })
  }

  /**
   * The database checks whose refusal the API names, by constraint name: a `CHECK` constraint, or a trigger's
   * `raise exception ... using errcode = 'check_violation', constraint = '<name>'`. A write one refuses is a `400`
   * `invalid-record` whose error has the name as its `code` and the label as its message, never the database's own text;
   * the admin app shows the label, translated as `resources.<resource>.checks.<name>.label`, with `{field}` values from
   * the record. With `field`, and `path` inside a JSON field, the error names that field instead of the whole record, so
   * a form or an action's dialog shows the label under its input. A name is declared once across the app. See
   * [Checks the database makes](docs/website/src/content/docs/reference/data-config.mdx#checks-the-database-makes).
   *
   * @example
   * ```ts
   * .checks({ tasks_parked_by_hand: { label: '{title} waits for a day, so it stays parked.' } })
   * ```
   */
  checks(checks: Record<string, CheckModel>) {
    return this.next({ checks })
  }

  /** The field holding the owning user's id, which `.own` capability scopes filter on. */
  owner(pick: (r: FieldRefs<F>) => Ref) {
    return this.next({ owner: pick(this.refs()).name })
  }

  /**
   * A unique key of the table, as its fields, whose conflict on create opens the record already holding those values:
   * the API's 409 names that record's key (`existing.key`) to a caller who may read it, and the create form opens it.
   * The fields must be exactly the columns of a unique index or constraint, such as one over a generated column. See
   * [Opening an existing record](docs/website/src/content/docs/reference/data-config.mdx#opening-an-existing-record).
   *
   * @example
   * ```ts
   * .openExisting((r) => [r.organization_id, r.member_key])
   * ```
   */
  openExisting(pick: (r: FieldRefs<F>) => Ref[]) {
    return this.next({ openExisting: pick(this.refs()).map((ref) => ref.name) })
  }

  /**
   * The field holding the id of the user who created the record, such as a chat message's sender: every create sets it
   * to the signed-in user's id, and no request may write it, so it is never the client's word. A create by no user
   * leaves it empty.
   *
   * @example
   * ```ts
   * .author((r) => r.author_id)
   * ```
   */
  author(pick: (r: FieldRefs<F>) => Ref) {
    return this.next({ author: pick(this.refs()).name })
  }

  /**
   * The integer field holding the records' order, 1 the first, which a list's **Reorder** button changes by dragging the
   * records; a move renumbers them 1, 2, 3, ... in one batch `reorder`. With `within`, a relation, each parent's records
   * have an order of their own, as an invoice's items do, sorted in the parent's related section. The field must be
   * sortable and `within` filterable. With `after`, a record never ranks above the records it depends on through a join
   * resource (see {@link PositionAfterModel}), which `reorder` checks. See
   * [Reordering by hand](docs/website/src/content/docs/reference/ui-config.mdx#reordering-by-hand).
   *
   * @example
   * ```ts
   * .position((r) => r.position, { within: (r) => r.invoice_id })
   * .position((r) => r.position, { after: { resource: 'task_dependencies', field: 'task_id', key: 'depends_on_id', while: 'status != "done"' } })
   * ```
   */
  position(pick: (r: FieldRefs<F>) => Ref, o: { within?: (r: FieldRefs<F>) => Ref; after?: PositionAfterModel } = {}) {
    const within = o.within?.(this.refs()).name
    return this.next({ position: { field: pick(this.refs()).name, ...(within !== undefined && { within }), ...(o.after && { after: { ...o.after } }) } })
  }

  /**
   * A relation whose record each record belongs to, and the access on it writing them needs: creating a record, changing
   * it (the parent it leaves and the one it moves to), deleting and undeleting it all need `access` on the parent,
   * checked with the caller's own access rules on its resource and locked until the write commits. With `read`, every
   * read of its records (lists, counts, aggregates, gets and labels) also keeps to those whose parent the caller reads
   * there. A null relation checks nothing; each call adds a check. See
   * [Records that belong to another](docs/website/src/content/docs/reference/access.mdx#records-that-belong-to-another).
   *
   * @example
   * ```ts
   * .parent((r) => r.vm_id, 'update')
   * ```
   */
  parent(pick: (r: FieldRefs<F>) => Ref, access: ParentAccess) {
    return this.next({ parents: [...(this.state.parents ?? []), { field: pick(this.refs()).name, access }] })
  }

  /**
   * The record each record belongs to, named by two text fields: its resource and its key. It may be of any resource of
   * `among`, which gives each one's primary key field. Every read keeps to the records whose parent the caller reads, as
   * `.parent(..., 'read')` does for a relation; one whose parent is gone, or of a resource that `among` leaves out, is read by
   * nobody. It cannot be of the resource itself. Writes are not checked against it. See
   * [Records that belong to another](docs/website/src/content/docs/reference/access.mdx#records-that-belong-to-another).
   *
   * @example
   * ```ts
   * .parentNamedBy((r) => ({ resource: r.resource, key: r.record_key }), { jobs: 'id', companies: 'id' })
   * ```
   */
  parentNamedBy(pick: (r: FieldRefs<F>) => { resource: Ref; key: Ref }, among: Readonly<Record<string, string>>) {
    const { resource, key } = pick(this.refs())
    return this.next({ parentNamedBy: { resource: resource.name, key: key.name, among: { ...among } } })
  }

  /**
   * Declares the resource's records links between two others, such as tasks and the objectives they serve, so a record
   * of either side lists the other's records, and those that point at them, at
   * [`/{parent}/{key}/{resource}`](docs/website/src/content/docs/reference/api.md#lists-under-a-record). Both are
   * filterable relations of one column. A list still reads as itself: a task's address stays `/tasks/{key}`.
   *
   * @example
   * ```ts
   * .links((r) => [r.objective_id, r.task_id])
   * ```
   */
  links(pick: (r: FieldRefs<F>) => readonly [Ref, Ref]) {
    const [first, second] = pick(this.refs())
    return this.next({ links: [first.name, second.name] })
  }

  /**
   * The events changes to its records raise, captured in the database for every write, from the API or elsewhere. See
   * [Declaring events](docs/website/src/content/docs/reference/events.mdx#declaring-events).
   *
   * @example
   * ```ts
   * .events((e, r) => [
   *   ...e.crud(),
   *   e.becomes('large', 'total > 1000'),
   *   e.updated('statusChanged', { changed: [r.status] }),
   *   e.updated('reopened', { from: 'status = "cancelled"', when: 'status != "cancelled"' }),
   * ])
   * ```
   */
  events(define: (e: EventHelpers<RecordOf<F>>, r: FieldRefs<F>) => EventSpec[]) {
    return this.next({ events: define(eventHelpers<RecordOf<F>>(), this.refs()) })
  }

  /**
   * Keeps every change of its records, from the API or elsewhere: the fields before and after, and who made it. The
   * record page shows it as History, and admins list every change as Activity. See
   * [Record history](docs/website/src/content/docs/reference/history.mdx). `ignore` names fields whose changes are not
   * captured at all, such as counts the database keeps: an update of only those keeps nothing, and no change holds them.
   *
   * @example
   * ```ts
   * .history({ ignore: ['tasks_done', 'progress'] })
   * ```
   */
  history(options: { ignore?: readonly (keyof FieldRefs<F> & string)[] } = {}) {
    return this.next({ history: true, ...(options.ignore && { historyIgnore: [...options.ignore] }) })
  }

  /**
   * Lets the people who may read a record comment on it, and mention others who may read it too, who get an email. The
   * record page shows the thread with `l.comments()`, and admins list every comment as Comments. See
   * [Record comments](docs/website/src/content/docs/reference/comments.mdx).
   */
  comments() {
    return this.next({ comments: true })
  }

  /**
   * Refreshes the pages open on its records and lists as soon as they change, from the API or elsewhere: the server
   * tells each open app which records changed, never their values, and the app reads them again as its user. See
   * [Live updates](docs/website/src/content/docs/reference/live.mdx). `reads` names the resources whose changes
   * refresh it in place of its own, for one backed by a database view, which takes no trigger: see
   * [Resources backed by a view](docs/website/src/content/docs/reference/live.mdx#resources-backed-by-a-view).
   * `triggers: false` leaves its live updates to the live queries of the realtime relay's change stream, which reads
   * the WAL: no trigger captures its changes for them, so a write that changes many of its rows stays one write each,
   * and pages without the relay do not hear of them.
   *
   * @example
   * ```ts
   * .live({ reads: ['messages', 'replies'] })
   * ```
   */
  live(spec: { reads?: string[]; triggers?: false } = {}) {
    return this.next({ live: true, ...(spec.reads && { liveReads: [...spec.reads] }), ...(spec.triggers === false && { liveTriggers: false as const }) })
  }

  /**
   * A value worked out from other records for each of its records, which Protobase keeps current: it records what the
   * compute function, the default export of `derived/<resource>.<name>.ts`, read, and runs it again when a change
   * touches that or a time check flips. `into` is the read-only field it goes into, or a field of another resource's
   * record of the same key; `job` is enqueued each time the value changes. `reads` names the other resources it may
   * read. See [Derived values](docs/website/src/content/docs/reference/derived.mdx).
   *
   * @example
   * ```ts
   * .derived('verdict', { into: (r) => r.verdict, reads: ['tasks'] })
   * ```
   */
  derived(name: string, spec: DerivedSpec<F>) {
    const into = typeof spec.into === 'function' ? { resource: this.state.name, field: spec.into(this.refs()).name } : spec.into
    const value: DerivedModel = { name, ...(into && { into }), ...(spec.job && { job: spec.job }), reads: [...(spec.reads ?? [])], ...(spec.track === false && { track: false as const }) }
    return this.next({ derived: [...(this.state.derived ?? []), value] })
  }

  /**
   * Effects that keep outside objects in step with its records, for objects whose handle no field holds, such as a key
   * named from the record: each runs after an insert, after an update of a field in its `on`, and once the record is
   * gone. Each call adds effects. For an object with a handle, put the effect on the field that holds it with
   * `.effect()`. See [Effects](docs/website/src/content/docs/reference/effects.mdx).
   *
   * @example
   * ```ts
   * .effects([moveKey])
   * ```
   */
  effects(effects: readonly Effect[]) {
    return this.next({ effects: [...(this.state.effects ?? []), ...effects] })
  }

  /**
   * Keeps its records in step with those of an outside system: how that lists them, and how a row fills the fields. It
   * keeps their [history](docs/website/src/content/docs/reference/history.mdx) too. See
   * [Sync](docs/website/src/content/docs/reference/sync.mdx).
   *
   * @example
   * ```ts
   * .sync(crm, { path: 'people', rows: 'data', key: { from: 'id', into: 'external_id' }, everything, changed, map: { email: 'emails.primary' } })
   * ```
   */
  sync(source: SyncSource, spec: SyncSpec) {
    return this.next({ sync: { ...spec, source }, history: true })
  }

  /** Its sync, with its code. */
  syncDefinition(): SyncDefinition | undefined {
    return this.state.sync
  }

  /**
   * Declares the app's action capabilities and their display labels. Use `actionCapability(name)`
   * in roles and function options. See [Action capabilities](docs/website/src/content/docs/reference/access.mdx#action-capabilities).
   */
  actionCapabilities<const Labels extends Readonly<Record<string, string>>>(labels: Labels) {
    checkActionLabels(this.state.name, labels)
    return new ResourceBuilder<F, K, N, Extract<keyof Labels, string>>(
      { ...this.state, actionCapabilities: { ...labels } },
      this.validators,
      this.accessRules,
      this.computedReveals,
      this.preparers,
    )
  }

  /**
   * Makes these actions grantable on individual records in an organization. The optional parent is an indexed
   * relation. See [Record grants](docs/website/src/content/docs/reference/access.mdx#record-grants).
   */
  recordGrants({ actions, parent }: { actions: readonly ('read' | 'update' | 'delete' | A)[]; parent?: (r: FieldRefs<F>) => Ref }) {
    for (const action of actions) {
      if (!['read', 'update', 'delete'].includes(action) && !Object.hasOwn(this.state.actionCapabilities ?? {}, action)) {
        throw new Error(`Resource "${this.state.name}" cannot grant undeclared action "${action}" on records`)
      }
    }
    return this.next({ recordGrants: { actions: [...new Set(actions)], ...(parent && { parent: parent(this.refs()).name }) } })
  }

  /** The capability string of a declared action, such as `workspaces.deploy`. */
  actionCapability<const Action extends A>(action: Action): ActionCapability<N, Action> {
    if (!Object.hasOwn(this.state.actionCapabilities ?? {}, action)) {
      throw new Error(`Resource "${this.state.name}" has no action capability "${action}"`)
    }
    return `${this.state.name}.${action}` as ActionCapability<N, Action>
  }

  /**
   * Leaves it out of role wildcards over resources such as `*.read`: with roles, only `*` itself and capabilities that
   * name it, such as `webhook_subscriptions.read`, grant it. For resources whose records hold secrets, which a role
   * written as "read everything" should not reach. See [Resources that need named grants](docs/website/src/content/docs/reference/access.mdx#resources-that-need-named-grants).
   */
  explicitGrants() {
    return this.next({ explicitGrants: true })
  }

  /**
   * The read-only field whose change makes a record's new ETag, for a table whose `version` column does not change on
   * every write: one every record has, and not a sensitive one. Without it a `version` column is used, then
   * `updated_at`, then a hash of the row.
   */
  etagFrom(pick: (r: FieldRefs<F>) => Ref) {
    return this.next({ etagFrom: pick(this.refs()).name })
  }

  /** The code predicates (`match`) of its events, by event name. */
  eventMatches() {
    return eventMatches(this.toModel(), this.state.events ?? [])
  }

  /** Its effects, its fields' and its own, by name. */
  effectDefinitions(): Record<string, Effect> {
    return Object.fromEntries(effectsOf(this.state).map(({ effect }) => [effect.name, effect]))
  }

  /**
   * A field worked out on the server for the person reading, such as whether a record is their favourite or the names
   * of a conversation's other members: `compute` gets the page of records a read returns and the caller, once per read
   * and never once per record, and gives one value per record. Every read that asks for it reads the fields `reads`
   * names too. It is stored nowhere, so ETags, history, events and the filters of access rules do not see it, and it
   * cannot be filtered or sorted by. Shown as `field`, read-only and optional. Declare it after `.fields()`. See
   * [Reader fields](docs/website/src/content/docs/reference/data-config.mdx#reader-fields).
   *
   * @example
   * ```ts
   * .reader('is_favorite', { field: f.boolean(), reads: (r) => [r.id], compute: isFavorite })
   * ```
   */
  reader<const R extends string, T extends AnyField>(name: R, spec: ReaderSpec<F, T>) {
    const reads = spec.reads(this.refs()).map((ref) => ref.name)
    const reader = { field: spec.field.readOnly().optional(), reads, compute: spec.compute as ReaderCompute }
    return new ResourceBuilder<F & Record<R, T extends Field<infer V> ? Field<V | null> : T>, K, N, A>(
      { ...this.state, readers: { ...this.state.readers, [name]: reader } },
      this.validators as never,
      this.accessRules as never,
      this.computedReveals as never,
      this.preparers as never,
    )
  }

  /** Its reader fields' code, by name. */
  readerDefinitions(): Record<string, ReaderDefinition> {
    return Object.fromEntries(Object.entries(this.state.readers ?? {}).map(([name, { reads, compute }]) => [name, { reads, compute }]))
  }

  /**
   * A rule over the whole record, run after the field checks on every create and update. Its issues answer `400` with
   * the field named, and with `path` the key inside a JSON field. Each call adds a rule.
   *
   * @example
   * ```ts
   * .validate((repair) => (repair.status === 'collected' && !repair.paid ? [{ field: 'paid', message: 'A bike leaves the shop paid' }] : undefined))
   * ```
   */
  validate(validator: Validator<F>) {
    return new ResourceBuilder<F, K, N, A>(this.state, [...this.validators, validator], this.accessRules, this.computedReveals, this.preparers)
  }

  /**
   * Fills in or rewrites the values of every create and update on the server before they are written, inside the
   * write's transaction, after the field checks and `.validate()` rules, which check what it returns again: it returns
   * the values to write, and may set read-only fields, such as a generated key, which no request can. It throws a `FieldIssue` to refuse the write with
   * `422` and the field named. It does database and CPU work only; work that waits on the network goes in a job a write
   * hook enqueues. Each call adds one, run in order. See
   * [Preparing a record](docs/website/src/content/docs/reference/data-config.mdx#preparing-a-record).
   *
   * @example
   * ```ts
   * .prepare((values, { operation }) => (operation === 'create' ? { ...values, token: crypto.randomUUID() } : values))
   * ```
   */
  prepare(preparer: Preparer<RecordOf<F>>) {
    return new ResourceBuilder<F, K, N, A>(this.state, this.validators, this.accessRules, this.computedReveals, [...this.preparers, preparer])
  }

  /**
   * Rules per operation (`list`, `read`, `create`, `update`, `delete`). A rule returns `true`, `false`, or a filter that
   * limits the rows. An operation without a rule needs its capability when the app has roles. See
   * [Access](docs/website/src/content/docs/reference/access.mdx).
   *
   * @example
   * ```ts
   * .access({
   *   read: roles.can('work_orders.read'),
   *   update: roles.can('work_orders.update').and((_ctx, record) => (record as { status: string }).status !== 'done'),
   *   delete: roles.is('admin'),
   * })
   * ```
   *
   * `readWithoutOrganization` lets more people read the records whose `.tenant()` field is empty, which otherwise only a
   * role that reads every organization sees.
   */
  access(rules: Access<F>) {
    return new ResourceBuilder<F, K, N, A>(this.state, this.validators, { ...this.accessRules, ...rules }, this.computedReveals, this.preparers)
  }

  /**
   * Values revealed like sensitive fields, by name, but made when one is asked for instead of read from a column: a
   * secret another service keeps, or a file of settings built from several. `POST /{resource}/{key}:reveal` with
   * `{ "field": "<name>" }` answers one for a caller who may read the record, after the same audit event as a field's
   * reveal. Each call adds names, which no field may have. See
   * [Computed reveals](docs/website/src/content/docs/reference/data-config.mdx#computed-reveals).
   *
   * @example
   * ```ts
   * .reveals({ env: { value: (app) => secrets.envFile(app.id), read: roles.is('owner'), strongSignIn: { minutes: 15 } } })
   * ```
   */
  reveals(reveals: Record<string, ComputedReveal<RecordOf<F>>>) {
    for (const [name, reveal] of Object.entries(reveals)) {
      if (Object.hasOwn(this.state.fields ?? {}, name)) throw new Error(`Resource "${this.state.name}": the reveal "${name}" has the name of a field`)
      const minutes = reveal.strongSignIn?.minutes
      if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1)) throw new Error(`Resource "${this.state.name}": the reveal "${name}" needs minutes of at least 1`)
    }
    return new ResourceBuilder<F, K, N, A>(this.state, this.validators, this.accessRules, { ...this.computedReveals, ...reveals }, this.preparers)
  }

  /** Role-based rules per field, for fields that declared `.access(...)`, its reader fields' included. */
  fieldAccess() {
    const readers = Object.entries(this.state.readers ?? {}).map(([key, { field }]) => [key, field] as const)
    return Object.fromEntries(
      [...Object.entries(this.state.fields ?? {}), ...readers].flatMap(([key, field]) => (field?.meta.access ? [[key, field.meta.access]] : [])),
    ) as Record<string, FieldAccess>
  }

  /** The resource as the server and the app read it. Throws when the table, fields or key are missing, or a field option conflicts with another. */
  toModel(): ResourceModel {
    return buildResourceModel(this.state)
  }

  /** The Zod schema of a whole record, from its fields' schemas. */
  recordSchema() {
    const shape = Object.fromEntries(
      Object.entries(this.state.fields ?? {}).flatMap(([key, field]) =>
        field ? [[key, field.schema]] : [],
      ),
    )
    return z.object(shape) as unknown as z.ZodType<RecordOf<F>>
  }

  /** The columns of the fields given as `null`, which the resource ignores on purpose. */
  ignoredColumns() {
    return ignoredColumns(this.state.fields)
  }

  private refs() {
    return createRefs<FieldRefs<F>>((name) => ({ name }), this.knownFields())
  }

  /** @internal */
  knownFields() {
    return Object.entries(this.state.fields ?? {})
      .filter(([, field]) => field !== null)
      .map(([key]) => key)
  }

  private next(patch: Partial<ResourceState>) {
    return new ResourceBuilder<F, K, N, A>({ ...this.state, ...patch }, this.validators, this.accessRules, this.computedReveals, this.preparers)
  }
}

/**
 * A resource: one table of an existing database, its columns as fields, its key and the rules around it. `name` is its
 * address (`/api/v1/<name>`) and how other config refers to it. See
 * [Data config](docs/website/src/content/docs/reference/data-config.mdx).
 *
 * @example
 * ```ts
 * export const customers = resource('customers')
 *   .table('shop.customers')
 *   .fields({
 *     id: f.integer().readOnly().filterable().sortable().dbDefault(),
 *     name: f.text().min(2).filterable().sortable(),
 *     email: f.text().optional().filterable(),
 *   })
 *   .primaryKey((r) => r.id)
 *   .search((r) => [r.name, r.email])
 * ```
 */
export const resource = <const N extends string>(name: N) => new ResourceBuilder<{}, never, N, never>({ name })
