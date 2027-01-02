import type { FilterExpr, RelatedFilter, ResourceModel } from '../model'

/** An operation on a resource that access rules decide; `list` falls back to the `read` rule. */
export type AccessAction = 'list' | 'read' | 'create' | 'update' | 'delete'

/** The signed-in user as access rules see it; roles come from the auth user record. */
export type AccessUser = {
  /** The user's id, which `.own` compares with the resource's `.owner(...)` field. */
  id?: string | number
  /** The user's roles, with organizations those of the membership too. */
  roles?: readonly string[]
  [key: string]: unknown
}

/** What an access rule is given: who asks, for which operation, and where. */
export type AccessContext = {
  /** Always set by the server; optional in the type so rules stay callable with a bare context. */
  user?: AccessUser
  /** The operation being decided. */
  operation?: AccessAction
  /** The record the operation is on, when there is one. */
  record?: unknown
  /** With organizations, the one the request works in; `.tenant` resources are scoped to it already. */
  organization?: {
    /** The organization's id. */
    id: string | number
    /** The caller's organization role there, read from the auth store for this request; absent for someone who is no member. */
    role?: 'owner' | 'admin' | 'member'
  }
  /**
   * Set by the resolver for field rules: whether the caller holds a capability on every row and field, such as
   * `workflow_runs.read`, for a field that shows what another resource holds. A wildcard over resources such as `*.read`
   * does not count; without roles, it is what an operation without a rule gets.
   */
  holds?: (capability: string) => boolean
  /**
   * Set by the resolver for row rules: what an operation without a rule gets, which is what the caller's roles grant on
   * this resource; `byRole()` is the rule that asks it.
   */
  byRole?: (operation: AccessAction) => AccessResult | Promise<AccessResult>
  /**
   * Set by the server for field rules: whether the write comes from a form on its page, so a field such as its answers can
   * be changed there alone.
   */
  throughForm?: boolean
  /** The server's row predicate for a grantable capability on this resource. Only available to row rules. */
  recordFilter?: (action: string) => FilterExpr
  /** Set by the server: the condition a `related()` term of a role's filter puts on this resource's records. */
  relatedRecords?: (term: RelatedFilter) => FilterExpr
  /** Set by the resolver; scoped capabilities (`.own`) need `model.owner`. */
  model?: ResourceModel
  [key: string]: unknown
}

/**
 * What an access function may return: a verdict, or a filter that is ANDed into the query.
 * The filter is AIP-160 text or a `FilterExpr` built with `where`.
 */
export type AccessResult = boolean | string | FilterExpr

/**
 * A rule at the resource level. Without a record it decides the operation and may return a row
 * filter; with `(ctx, record, input)` it is a record-level check. A rule that reads the record or
 * input when called without them, or throws a `TypeError`, marks the operation as record-checked;
 * a list is then refused, since it does not run the rule on each row.
 */
export type AccessFn<R = any> = (
  ctx: AccessContext,
  record?: R,
  input?: Partial<R>,
) => AccessResult | Promise<AccessResult>

/**
 * Who else reads the records of no organization, those whose `.tenant()` field is empty: a verdict, or a filter on those
 * records. It decides without the record, as a list asks it once.
 */
export type WithoutOrganizationRule = (ctx: AccessContext) => AccessResult | Promise<AccessResult>

/** A field rule is role-based: it never sees a record, so readable columns are fixed per request. */
export type FieldRule = (ctx: AccessContext) => AccessResult | Promise<AccessResult>

/** A field's own rules, `.access({ read, create, update })` on the field; an operation without one follows the resource. */
export type FieldAccess = {
  /** Whether the caller may see the field. */
  read?: FieldRule
  /** Whether the caller may set the field when creating a record. */
  create?: FieldRule
  /** Whether the caller may change the field when updating a record. */
  update?: FieldRule
}
