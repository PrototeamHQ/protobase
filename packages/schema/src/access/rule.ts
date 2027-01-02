import { andResults, normalize, orResults } from './combine'
import type { AccessAction, AccessFn, AccessResult } from './types'

/** An access function that can be combined with plain functions or other rules. */
export type Rule<R = any> = AccessFn<R> & {
  /** Both must allow; filters are ANDed. The other side is not run once this one denies. */
  and: (other: AccessFn<R>) => Rule<R>
  /** Either may allow; filters are ORed. The other side is not run once this one allows. */
  or: (other: AccessFn<R>) => Rule<R>
}

// A rule that needs the record throws a TypeError without one; held back so the other side can still decide.
const settle = async <R>(fn: AccessFn<R>, ...args: Parameters<AccessFn<R>>) => {
  try {
    return { result: normalize(await fn(...args)) }
  } catch (error) {
    if (error instanceof TypeError) return { error }
    throw error
  }
}

// The left side runs first and the right only when the left leaves it open; a side returning `decided` settles the
// result even when the other threw for want of the record, so a missing record never widens access.
const combine =
  <R>(join: (a: AccessResult, b: AccessResult) => AccessResult, decided: boolean, left: AccessFn<R>, right: AccessFn<R>): AccessFn<R> =>
  async (...args) => {
    const a = await settle(left, ...args)
    if (a.result === decided) return decided
    const b = await settle(right, ...args)
    if (b.result === decided) return decided
    if (a.error) throw a.error
    if (b.error) throw b.error
    return join(a.result!, b.result!)
  }

// Only app action rules need validation against declarations when the server builds.
const actionChecks = new WeakMap<object, readonly string[]>()

export const actionChecksOf = (fn: AccessFn) => actionChecks.get(fn) ?? []

export const capabilityRule = (capability: string, fn: AccessFn): Rule => {
  const built = rule(fn)
  actionChecks.set(built, [capability])
  return built
}

const combinedRule = <R>(join: (a: AccessResult, b: AccessResult) => AccessResult, decided: boolean, left: AccessFn<R>, right: AccessFn<R>): Rule<R> => {
  const built = rule(combine(join, decided, left, right))
  const checks = [...actionChecksOf(left), ...actionChecksOf(right)]
  if (checks.length > 0) actionChecks.set(built, checks)
  return built
}

/**
 * Wraps an access function so it combines with others through `.and()` and `.or()`; `roles.can()` and `roles.is()`
 * return such rules already.
 *
 * @example
 * ```ts
 * const notShipped = rule((ctx, order) => order?.status !== 'shipped')
 * resource('orders').access({ update: notShipped.and(roles.can('orders.update')) })
 * ```
 */
export const rule = <R = any>(fn: AccessFn<R>): Rule<R> => {
  const built: Rule<R> = Object.assign((ctx: Parameters<AccessFn<R>>[0], record?: R, input?: Partial<R>) => fn(ctx, record, input), {
    and: (other: AccessFn<R>) => combinedRule(andResults, false, built, other),
    or: (other: AccessFn<R>) => combinedRule(orResults, true, built, other),
  })
  const checks = actionChecksOf(fn)
  if (checks.length > 0) actionChecks.set(built, checks)
  return built
}

/**
 * The rule an operation without one follows: what the caller's roles grant on this resource, for the operation being
 * decided or for `operation`. It lets a resource narrow what the app's roles grant without naming them, as a module has to.
 *
 * @example
 * ```ts
 * resource('reports').access({ read: byRole().and((ctx) => where.or(where.eq('status', 'sent'), where.eq('author_id', ctx.user!.id!))) })
 * ```
 */
export const byRole = (operation?: AccessAction): Rule =>
  rule((ctx) => {
    const asked = operation ?? ctx.operation
    if (!ctx.byRole || !asked) throw new Error('byRole() is a rule of a resource, which the server decides')
    return ctx.byRole(asked)
  })
