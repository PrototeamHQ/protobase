import type { FunctionDocuments } from './documents/function-documents'
import type { UnsubscribeLinks } from './mail/unsubscribe/unsubscribe-links'
import type { FieldDecrypter } from './encryption/decrypt-field-types'
import type { JobDefinition } from './jobs/job-types'
import type { Hono } from 'hono'
import type { DialogModel, PageModel } from '@protobase/layout'
import type { Db, ScopedTables } from '@protobase/query'
import type { KeyType, ResourceModel, ViewModel } from '@protobase/schema'
import type { RealtimePrune } from './realtime/realtime-prune'

export type TenantValue = string | number

/** The person a request is for: their key and roles, and the address their token names, when it names one. */
export type User = { id: string | number; roles: string[]; email?: string }

/**
 * The organization a request works in, with organizations on: the same value as `tenant`, and the caller's organization
 * role there, read from the store for this request; absent for someone who is no member there.
 */
export type SessionOrganization = { id: TenantValue; role?: 'owner' | 'admin' | 'member' }

/** A tenant the person is a member of, with the roles they act with there. */
export type Membership = { tenant: TenantValue; roles: string[] }

/** `anonymous` marks a request without a token, served as the project's `anonymous` role. */
export type Session = {
  user: User
  tenant?: TenantValue
  organization?: SessionOrganization
  /**
   * The tenants the person is a member of, each with the roles they act with there, read when a list of a resource
   * with `.tenant(pick, { across: 'memberships' })` needs them. An authenticator sets it only when it knows them; without
   * it, such lists read `tenant` alone. It must never answer a tenant the person is not a member of.
   */
  memberships?: () => Promise<Membership[]>
  /**
   * The roles the person holds in every organization, not as a member of one, read when one of `user.roles` is granted
   * `<resource>.read.all_organizations`, which only counts through such a role. An authenticator sets it only when it
   * knows them; without it, no request of the session reads every organization.
   */
  globalRoles?: () => Promise<string[]>
  anonymous?: true
  /**
   * The client acting as the user, including a personal access token, with its id and scopes at this endpoint.
   * `expiresAt`, in seconds since the epoch, is when its credential stops working, including clock tolerance for
   * a device or `Infinity` for a personal access token that never expires. Defaults to the JWT's own `exp`.
   * A grant checked against a live connection has its `consentId`, the `consent_id` returned on Allow.
   * At MCP a named host client has a `hostTokenHash` binding approvals to this token alone.
   * For a provider device, `id` identifies the linked device account and `deviceSession` its current sign-in at the app.
   */
  client?: { id: string; scopes: string[]; consentId?: string; expiresAt?: number; hostTokenHash?: string; device?: true; deviceSession?: string }
  /**
   * The user's own sign-in this request comes with: its session id, when it has one, and whether staff started it as
   * the user. An authenticator sets it only when it knows; without it, what only the user may do, such as registering
   * their devices for notifications, is refused. `strongAt` reads when the sign-in last proved a passkey or a second
   * step, `undefined` when it never did; without it, a reveal that needs a recent strong sign-in is refused.
   */
  signIn?: { session?: string; staff: boolean; strongAt?: () => Promise<Date | undefined> }
  /**
   * The personal access token this request comes with: its id, and when it expires, in seconds since the epoch
   * (`Infinity` for never). Relay tickets and live tokens of the request are bound to it, so its revocation ends them.
   */
  accessToken?: { id: string; expiresAt: number }
}

/**
 * A session as the server reads with it: `everyOrganization` marks one that reads every organization's records and
 * those of none instead of working in one, and writes nothing (see `everyOrganizationSession`). `withoutOrganization`
 * marks one reading a record of none by the resource's `readWithoutOrganization` rule, which writes it nothing either.
 */
export type ReadSession = Session & { everyOrganization?: true; withoutOrganization?: true }

/**
 * Resolves the caller of a request, or throws a 401 problem (see `unauthorized`). `userIdType` declares the type of
 * the ids of the users it returns, which `.owner()` fields are checked against at startup, such as `'uuid'` for an
 * authenticator that maps the signed-in account to the app's own user row.
 */
export type Authenticator = ((request: Request) => Promise<Session> | Session) & { userIdType?: KeyType }

export type AdminEnv = { Variables: { session: Session } }

export type Row = Record<string, unknown>

export type WriteOperation = 'create' | 'update' | 'delete' | 'undelete'

/** Passed to every pipeline hook, inside the write transaction, after the row was written. */
export type WriteEvent = {
  operation: WriteOperation
  resource: ResourceModel
  user: User
  tenant?: TenantValue
  /** The writer is a visitor without a token, through a public form. */
  anonymous?: true
  /** The writer's session as the API resolved it, for a hook that allows a write only for someone signed in as themselves (`ownSignInUser`). */
  session: Session
  before?: Row
  after?: Row
}

/** Extension point of the write pipeline: a hook that throws rolls the write back. */
export type PipelineHook = (event: WriteEvent, trx: Db) => Promise<void>

/**
 * A check of a create or update before its transaction opens, with the body as the caller sent it, for what needs the
 * network, such as resolving a host: it throws to refuse the write.
 */
export type WriteCheck = (write: { resource: string; operation: 'create' | 'update'; body: unknown }) => Promise<void>

/** Where a request came from, as its headers say; proxies set `forwardedFor`, so it is only as trustworthy as they are. */
export type AuditOrigin = { userAgent?: string; forwardedFor?: string }

/** What happened, by whom, to which value. It never carries the value itself. */
export type FieldRevealedEvent = {
  type: 'field.revealed'
  /** ISO 8601, when the server answered. */
  at: string
  /** The caller; absent when a job read the value (`reader.job`). */
  actor?: { id: string | number; roles: string[] }
  /** The job or API function that read the value with `decryptField`; absent for a reveal. */
  reader?: { job: string } | { function: string }
  /** The caller's tenant (organization), or the record's for `decryptField`, when the resource has one. */
  tenant?: TenantValue
  resource: string
  /** The record's key as its URL has it (composite keys joined with a comma). */
  recordKey: string
  field: string
  origin: AuditOrigin
}

/** Someone with a global role started working in an organization they are not a member of. */
export type OrganizationEnteredEvent = {
  type: 'organization.entered'
  /** ISO 8601, when the server answered. */
  at: string
  /** Their global roles, which let them in. */
  actor: { id: string | number; roles: string[] }
  organization: TenantValue
  origin: AuditOrigin
}

export type AuditEvent = FieldRevealedEvent | OrganizationEnteredEvent

/**
 * Where audit events go. `publish` resolves once the event is accepted; when it rejects, the request that caused the
 * event fails, so nothing is revealed without its event. A real queue replaces the console one through
 * `options.audit` in `protobase.config.ts`.
 */
export type AuditQueue = { publish(event: AuditEvent): Promise<void> }

export type ScanGuardMode = 'reject' | 'warn' | 'off'

export type ViewSource = { toModel(): ViewModel }

export type PageSource = { toModel(): PageModel }

export type DialogSource = { toModel(): DialogModel }

/**
 * The admin API, the jobs it needs a worker to run (the delivery of resource events), the pruning of the realtime
 * tables a serving process starts once it listens and stops as it closes, its first round after one interval with
 * `waitFirst`, for a process that writes nothing at start, the answer of the requests it holds open
 * waiting, such as runners' claims, which a closing process gives at once (`stopHolding`), and the read of encrypted
 * fields that `startJobs` gives the jobs' context, and the path it answers `/meta` at.
 */
export type Admin = Hono<AdminEnv> & {
  jobs: JobDefinition[]
  /** Verifies the configured people audience against the live pin, if a feature needs it. */
  verifyPeople?: () => Promise<void>
  startRealtimePrune: (options?: { waitFirst?: boolean }) => RealtimePrune
  stopHolding: () => Promise<void>
  decryptField: FieldDecrypter
  /** The app's documents as a caller, which `startJobs` gives each job's context as the job's roles. */
  documents: (session: Session) => FunctionDocuments
  metaPath: string
  unsubscribe?: UnsubscribeLinks
  /**
   * The tables whose rows belong to one organization, which the app's functions, jobs and hooks see one organization
   * of (`startJobs`' `scope`), read once the store says whether organizations were on.
   */
  organizationScope: () => Promise<ScopedTables>
}
