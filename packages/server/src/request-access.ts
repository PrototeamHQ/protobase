import { recordFilter } from './record-grants/predicate'
import { checkFilter, restrictModel, resolveAccess, where, type AccessAction, type CheckedFilter, type FieldModel, type FilterExpr, type ResolvedAccess, type ResourceModel } from '@protobase/schema'
import { roleDecision } from '@protobase/schema/internal'
import type { Deps } from './deps'
import { maskEncrypted } from './encryption/mask-stored'
import { checkedFilter } from './filter-input'
import { lookupFields, type LinkedOptions, type LookupsToRead } from './lookup-fields'
import { checkOwnerId } from './owner-id'
import { parentReads } from './parent-reads'
import { scopeOfAny, tenantCondition, type Db, type ParentRead, type Scope } from '@protobase/query'
import { forbidden, notFound, unauthorized } from './problem'
import { relatedRecords } from './role-related'
import type { Entry } from './registry'
import { everyOrganizationSession } from './every-organization'
import { withShownLinks } from './shown-links'
import { outsideTenant, tenantScope } from './tenant'
import { trusted } from './trusted-model'
import type { ReadSession, Row, Session, TenantValue } from './types'

/** What else a list reads beside the caller's own tenant, with their access there: another tenant, or without one every tenant. */
export type OtherTenant = { tenant?: TenantValue; access: RequestAccess }

/**
 * Everything one request may do with one resource, resolved once: operations, row filters, and the model as this
 * user sees it. Every user-facing check and query uses `model`; hidden fields do not exist in it.
 */
export type RequestAccess = {
  entry: Entry
  session: ReadSession
  resolved: ResolvedAccess
  /** The full model: for access rules, tenant, soft delete and ETag columns. Never for anything the user names. */
  full: ResourceModel
  /**
   * Readable fields, sensitive ones included, and the lookup and reader fields the caller reads; `readOnly` unless writable. For
   * writing, `/meta` and revealing only.
   */
  readable: ResourceModel
  /**
   * Readable fields without the sensitive ones, lookup fields with how the caller reads them, and reader fields: everything a request names
   * and every response carries. Never sent to the caller, as its lookup fields hold the caller's scope on their linked
   * resources.
   */
  model: ResourceModel
  /** The other organizations a list-style read of it reads, for an access `readingAccess` resolved; else none. */
  others?: readonly OtherTenant[]
  /** The parents the caller must read for a record to be seen (`.parent(fk, 'read')`); every read keeps to them. */
  parents: ParentRead[]
  /** The session that reads the resource in every organization, for a role granted it by name (`everyOrganizationSession`). */
  everyOrganization?: ReadSession
  deps: Deps
}

export { trusted }

// What an access rule reads beside the person: the organization a request works in, with organizations on, and the records
// a role's filter or a record grant follows.
export const ruleContext = (session: Session, entry: Entry, deps: Deps) => ({
  relatedRecords: relatedRecords(entry, deps.registry.find, session),
  ...(session.organization && { organization: session.organization }),
  ...(entry.model.recordGrants && deps.grantNames && session.organization && !session.anonymous && {
    recordFilter: recordFilter(entry, deps.registry.find, deps.grantNames, session),
  }),
})

const withoutSensitive = (model: ResourceModel): ResourceModel => ({
  ...model,
  fields: Object.fromEntries(Object.entries(model.fields).filter(([, field]) => !field.sensitive)),
})

/**
 * The form a write comes through, which may set the fields it asks for, as far as the sender's roles may; `granted` lets
 * it set them all, for a public form that is itself the rule of who may send it. `own` are the fields the form alone sets, such as
 * whether it was sent, which its sender sets nowhere else. A form filled in before is saved again with the fields it
 * `changes`, by who may update them in its record. A field's rule learns from `ctx.throughForm` that a form writes it.
 * `accepts` looks at the record as it was written, in the write's transaction `trx`, and throws to undo it.
 */
export type FilledForm = ({ fields: readonly string[]; granted?: boolean } | { changes: readonly string[] }) & { own?: readonly string[]; accepts?: (trx: Db, record: Row) => Promise<void> }

// A caller without a token creates only through a public form, which has the rate limit and the bot check: anywhere
// else (the resources API, batches, uploads, `/meta`) the anonymous role's `create` does not exist.
const withoutAnonymousCreate = (resolved: ResolvedAccess, session: Session): ResolvedAccess =>
  session.anonymous ? { ...resolved, operations: { ...resolved.operations, create: false }, writableFields: { ...resolved.writableFields, create: [] } } : resolved

// Through a form its sender creates the form's fields, which they need not read: the one write made blind, since they
// never see the record it makes. They count as readable so the write can name them; nothing is read back.
const throughForm = (resolved: ResolvedAccess, form: FilledForm): ResolvedAccess => {
  if ('changes' in form) return { ...resolved, writableFields: { create: [], update: [...new Set([...resolved.writableFields.update.filter((name) => form.changes.includes(name)), ...(form.own ?? [])])] } }
  const create = form.granted ? [...form.fields] : [...new Set([...resolved.writableFields.create.filter((name) => form.fields.includes(name)), ...(form.own ?? [])])]
  return { ...resolved, operations: { ...resolved.operations, create: form.granted || resolved.operations.create }, readableFields: [...new Set([...resolved.readableFields, ...create])], writableFields: { create, update: [] } }
}

const noAccess: ResolvedAccess = {
  operations: { read: false, list: false, create: false, update: false, delete: false },
  recordChecks: [],
  readableFields: [],
  writableFields: { create: [], update: [] },
  rowFilter: {},
}

// A resource a `Settings` block shows holds each person's own settings: every caller, an admin holding `*` too, reads
// and writes only the records they own, and a caller without a token none.
const ownOnly = (resolved: ResolvedAccess, entry: Entry, session: Session): ResolvedAccess => {
  if (session.anonymous) return noAccess
  const own = checkFilter(trusted(entry.model), where.eq(entry.model.owner!, session.user.id as string))
  if (!own.ok) throw new Error(`The owner filter of "${entry.name}" is invalid: ${own.errors[0]!.message}`)
  const { rowFilter } = resolved
  const narrowed = (operation: keyof typeof rowFilter) => andFilters([rowFilter[operation], own.filter])
  return { ...resolved, rowFilter: { read: narrowed('read'), create: narrowed('create'), update: narrowed('update'), delete: narrowed('delete') } }
}

const withFields = (model: ResourceModel, fields: Record<string, FieldModel>): ResourceModel => {
  const { lookups: _lookups, readers: _readers, ...rest } = model
  return { ...rest, fields: { ...model.fields, ...fields } }
}

// The reader fields the caller reads: those whose every field read is among `fields`, the lookup fields they read included.
const readersOf = (model: ResourceModel, fields: Record<string, FieldModel>) =>
  Object.fromEntries(Object.entries(model.readers ?? {}).filter(([, field]) => field.reader!.reads.every((name) => Object.hasOwn(fields, name))))

/**
 * `form` is the public form a visitor sends, the only way a caller without a token creates. `chain` holds the resources
 * whose parents led to this one (see `parentReads`). `lookups: false` leaves the lookup fields out, for the access on a
 * parent or a linked resource, whose own lookup fields a read of this one never reads; `lookups: 'plain'` reads those
 * reading the one record there is, for a linked resource a picking lookup's filters read. `elsewhere` holds the caller's
 * sessions in the other organizations a list reads: a lookup field then also reads the linked records one of them may.
 * A read of every organization shows a relation's key only where the caller reads the record it points at (`withShownLinks`).
 */
export const requestAccess = async (deps: Deps, entry: Entry, session: ReadSession, form?: FilledForm, chain: readonly string[] = [], options: { lookups?: LookupsToRead; elsewhere?: readonly ReadSession[] } = {}): Promise<RequestAccess> => {
  const accessOptions = session.everyOrganization ? { ...deps.accessOptions, everyOrganization: true } : deps.accessOptions
  const all = await resolveAccess(entry.source, { user: { id: session.user.id, roles: session.user.roles }, ...ruleContext(session, entry, deps), ...(form && { throughForm: true }) }, accessOptions)
  const people = entry.name === deps.peoplePresence ? deps.appPeople : undefined
  const allowed = people && await people.available() && (session.anonymous || session.client || !(await people.has(String(session.user.id))))
    ? noAccess
    : form ? throughForm(all, form) : withoutAnonymousCreate(all, session)
  const resolved = deps.settingsResources.has(entry.name) ? ownOnly(allowed, entry, session) : allowed
  checkOwnerId(entry, session.user, resolved)
  // The reader fields the framework adds have no rule of their own: they are read with the fields they read
  const visible = restrictModel(entry.model, { ...resolved, readableFields: [...resolved.readableFields, ...entry.addedReaders] })
  // The tenant field tells which organization a record is in, so a caller who cannot read it reads their own alone
  const everyOrganization = visible.tenant === undefined ? undefined : await everyOrganizationSession(deps, entry, session)
  const restricted: ResourceModel = session.everyOrganization && visible.tenant !== undefined ? { ...visible, tenantAcross: 'all' } : visible
  const parentAccess = async (parent: Entry, along: readonly string[]) => {
    const access = await requestAccess(deps, parent, session, undefined, along, { lookups: false })
    return { resolved: access.resolved, full: access.full, scope: linkedScope(access) }
  }
  const elsewhere = options.elsewhere ?? []
  const linkedAccess = async (linked: Entry, { lookups = false, operation = 'read', reads }: LinkedOptions) => {
    const access = await requestAccess(deps, linked, session, undefined, [], { lookups: lookups && 'plain', elsewhere })
    const others = await Promise.all(elsewhere.filter((other) => !outsideTenant(linked, other)).map((other) => requestAccess(deps, linked, other, undefined, [], { lookups: false })))
    const scope = scopeOfAny([linkedScope(access), ...others.filter((other) => readsLinked(other, operation, reads)).map((other) => linkedScope(other))])
    return { resolved: access.resolved, full: access.full, model: access.model, scope }
  }
  const parents = await parentReads(entry, session, chain, parentAccess, deps.registry.find)
  const lookups = options.lookups === false ? { shown: {}, read: {} } : await lookupFields(entry, session, restricted, linkedAccess, deps.registry.find, options.lookups ?? true)
  // The scopes in which one of the caller's sessions reads a resource
  const readableIn = async (resource: string) => {
    const linked = deps.registry.find(resource)
    if (!linked) return
    const sessions = [session, ...elsewhere].filter((one) => !outsideTenant(linked, one))
    const accesses = await Promise.all(sessions.map((one) => requestAccess(deps, linked, one, undefined, [], { lookups: false })))
    return { model: linked.model, scopes: accesses.filter((access) => readsLinked(access, 'read', linked.model.primaryKey)).map((access) => linkedScope(access)) }
  }
  const stored = withFields(withoutSensitive(restricted), lookups.read)
  const everywhere = options.lookups === undefined && [session, ...elsewhere].some((one) => one.everyOrganization)
  const own = session.tenant === undefined ? undefined : tenantCondition(entry.model, { tenantValue: session.tenant })
  const read = everywhere ? { ...stored, fields: await withShownLinks(entry.model, stored.fields, readableIn, own) } : stored
  const readers = readersOf(restricted, read.fields)
  const readable = withFields(restricted, { ...lookups.shown, ...readers })
  return { entry, session, resolved, full: entry.model, readable, model: { ...read, fields: { ...read.fields, ...readers } }, parents, ...(everyOrganization && { everyOrganization }), deps }
}

// Whether this access shows a lookup field the linked records' `reads`: a rule that needs the record cannot run on each.
const readsLinked = ({ resolved, model }: RequestAccess, operation: 'read' | 'list', reads: readonly string[]) =>
  resolved.operations[operation] && !resolved.recordChecks.includes('read') && reads.every((name) => Object.hasOwn(model.fields, name))

export const hasNoAccess = (resolved: ResolvedAccess) => !Object.values(resolved.operations).some(Boolean)

/**
 * 403 when the operation is denied, 401 for a request without a token; a resource the user can do nothing with does not
 * exist for them.
 */
export const requireOperation = (access: RequestAccess, operation: AccessAction) => {
  if (access.resolved.operations[operation]) return
  if (hasNoAccess(access.resolved)) throw notFound(`There is no resource "${access.entry.name}"`)
  if (access.session.anonymous) throw unauthorized(`Send a bearer token to ${operation} ${access.entry.name}`)
  throw forbidden('access-denied', `You may not ${operation} ${access.entry.name}`)
}

// A field the caller cannot read is written blind only when the field's own rule for the write grants it, never by a
// rule it follows from its resource, so restricting a field's reads does not open it to every writer of the resource.
// A file field is never write-only: its upload and its stored-value no-op both need the field readable. Nor is the
// position field: checking a new rank against its dependencies compares the stored ranks the caller cannot read.
const writesBlind = (access: RequestAccess, name: string, mode: 'create' | 'update') =>
  access.entry.source.fieldAccess()[name]?.[mode] !== undefined && !access.full.fields[name]?.file && name !== access.full.position?.field

/**
 * Fields the caller may write on create or update: those they read (a sensitive field counts as read), and write-only
 * ones, which they cannot read but whose own write rule allows them (see `writesBlind`). The tenant column is always set
 * by the server.
 */
export const writableFields = (access: RequestAccess, mode: 'create' | 'update') =>
  access.resolved.writableFields[mode].filter((name) => (Object.hasOwn(access.readable.fields, name) || writesBlind(access, name, mode)) && name !== access.full.tenant)

/** The write-only fields: those the caller may write on create or on update but not read, in the model's order. */
export const writeOnlyFields = (access: RequestAccess) => {
  const writable = new Set([...writableFields(access, 'create'), ...writableFields(access, 'update')])
  return Object.keys(access.full.fields).filter((name) => writable.has(name) && !Object.hasOwn(access.readable.fields, name))
}

export const visibleFields = (access: RequestAccess): FieldModel[] => Object.values(access.model.fields)

export const andFilters = (filters: Array<CheckedFilter | undefined>): CheckedFilter | undefined => {
  const present = filters.filter((filter): filter is CheckedFilter => filter !== undefined)
  if (present.length < 2) return present[0]
  return { kind: 'and', args: present, span: { start: 0, end: 0 } }
}

/** The row filter that narrows which rows an operation may target: the read filter, plus the operation's own. */
export const targetFilter = (access: RequestAccess, operation: 'read' | 'create' | 'update' | 'delete') =>
  operation === 'read' ? access.resolved.rowFilter.read : andFilters([access.resolved.rowFilter.read, access.resolved.rowFilter[operation]])

// A session that reads every organization reads all of a resource its role is granted by name, and nothing of another.
// Any other reads its own tenant, and the records of none that the resource's `readWithoutOrganization` rule opens.
const readTenant = ({ entry, session, resolved }: RequestAccess): Pick<Scope, 'tenantValue' | 'tenantValues' | 'everyTenant' | 'withoutTenant'> | undefined => {
  if (entry.model.tenant && session.everyOrganization) return resolved.operations.read || resolved.operations.list ? { everyTenant: true } : { tenantValues: [] }
  const withoutTenant = resolved.withoutOrganization
  if (!entry.model.tenant || !withoutTenant) return tenantScope(entry, session)
  return { ...(session.tenant === undefined || session.withoutOrganization ? { tenantValues: [] } : { tenantValue: session.tenant }), withoutTenant }
}

/**
 * The query-layer scope of the caller's own tenant and what they read of none, or of every one for a session that reads
 * them all: it, the access row filter and the parents the caller reads against the full model, soft delete from the full
 * model.
 */
export const ownScope = (access: RequestAccess, fullModel: ResourceModel = access.full): Scope => {
  const rowFilter = access.resolved.rowFilter.read
  return { ...readTenant(access), ...(rowFilter && { rowFilter }), ...(access.parents.length > 0 && { parents: access.parents }), fullModel }
}

// The scope on a linked resource or a parent: without one of its tenants the caller reads no record of it, which is no error there.
const linkedScope = (access: RequestAccess): Scope =>
  outsideTenant(access.entry, access.session, access.resolved) ? { tenantValues: [], fullModel: access.full } : ownScope(access)

export const asFilter = (access: RequestAccess, expr: string | FilterExpr, operation: string): CheckedFilter => {
  if (typeof expr === 'string') return checkedFilter(trusted(access.full), expr)!
  const result = checkFilter(trusted(access.full), expr)
  if (!result.ok) throw new Error(`The ${operation} access rule of "${access.entry.name}" returned an invalid filter: ${result.errors[0]!.message}`)
  return result.filter
}

/**
 * The record-level rule of an operation, run with the stored record (and the input of a write). Returns a verdict, or a
 * filter that the caller checks in the database, so its semantics match reads exactly. The rule gets a set encrypted
 * field of the stored record as `encrypted`, never its ciphertext; the input it gets as written.
 */
export const recordDecision = async (access: RequestAccess, operation: AccessAction, record?: Row, input?: Row, roleOnly = false): Promise<boolean | CheckedFilter> => {
  const { entry, deps, full, session } = access
  const explicit = entry.source.accessRules[operation] ?? (operation === 'list' ? entry.source.accessRules.read : undefined)
  const fallback = deps.accessOptions.defaultAccess
    ? () => deps.accessOptions.defaultAccess === 'allow'
    : deps.accessOptions.roles
      ? deps.accessOptions.roles.can(`${entry.name}.${operation === 'list' ? 'read' : operation}`)
      : () => true
  const rule = explicit ?? fallback
  const stored = record && maskEncrypted(full, record)
  const context = ruleContext(session, entry, deps)
  if (roleOnly) delete context.recordFilter
  const asked = { user: { id: session.user.id, roles: session.user.roles }, ...context, model: full }
  const result = await rule({ ...asked, operation, record: stored, byRole: roleDecision(full, deps.accessOptions, asked) }, stored, input)
  if (typeof result === 'boolean') return result
  return asFilter(access, result, operation)
}
