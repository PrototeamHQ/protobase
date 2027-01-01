import type { ResolveOptions } from '@protobase/schema'
import { allOrganizations, parseCapability } from '@protobase/schema/internal'
import type { FunctionAccess } from './on-target'
import { actionCapabilityResource } from '../check-action-capabilities'
import { forbidden } from '../problem'
import { requireStrongSignIn, strongSignInDefaultMinutes } from '../strong-sign-in'
import type { Session } from '../types'
import type { FunctionOptions } from './define-function'

/** Whether a caller may call a function; a public one asks nobody. */
export type FunctionGate = (session: Session) => boolean

export type { FunctionAccess }

const open: FunctionGate = () => true

const holdsOf = (name: string, access: ResolveOptions) => {
  const holds = access.roles?.holds
  if (!holds) throw new Error(`The function "${name}" is gated by the app's roles, but they have no holds(user, capability): define them with defineRoles`)
  return holds
}

/**
 * Who may call a function, checked at startup: anyone, for a public one; one of its `roles`, or a caller holding all of its
 * `capability`. Without either, an app with roles lets in only callers holding `*`, unless `defaultAccess` is `allow`;
 * an app without roles lets in every signed-in caller.
 */
export const functionGate = (name: string, options: FunctionOptions, access: FunctionAccess): FunctionGate => {
  if ('target' in options && (options.public || !options.capability || !options.target || options.supabase)) {
    throw new Error(`The function "${name}" needs a protected capability and a target field`)
  }
  if (options.public) {
    if ('capability' in options) throw new Error(`The function "${name}" has a capability and is public: give one`)
    return open
  }
  const { roles, capability } = options
  if (roles && capability !== undefined) throw new Error(`The function "${name}" has both roles and a capability: give one`)
  if (roles) return (session) => roles.some((role) => session.user.roles.includes(role))
  if (capability !== undefined) {
    if (!access.roles) throw new Error(`The function "${name}" needs the capability "${capability}", but the app defines no roles`)
    // A member's role would pass here too, though the server counts this grant through a global role alone
    if (parseCapability(capability).scope === allOrganizations) {
      throw new Error(`The function "${name}" asks for "${capability}", which only the resources API reads by: declare an action capability, or name the function's roles`)
    }
    const model = actionCapabilityResource(capability, `function "${name}"`, access.findResource)
    const holds = holdsOf(name, access)
    if (options.target) {
      if (!model?.recordGrants?.actions.includes(parseCapability(capability).action) || !access.grantNames) {
        throw new Error(`The function "${name}" needs a declared recordGrants action for "${capability}"`)
      }
      // Only a candidate until invokeFunction checks the validated key in the handler's transaction.
      return (session) => Boolean(session.organization && !session.anonymous)
    }
    return (session) => holds(session.user, capability, model)
  }
  if (!access.roles || access.defaultAccess === 'allow') return open
  const holds = holdsOf(name, access)
  return (session) => holds(session.user, '*')
}

/**
 * Whether a page shows what a function draws to a caller: what its route admits. The route authenticates a protected
 * function's caller without the anonymous role's fallback, so a visitor without a token sees only a public function.
 */
export const shownGate = (gate: FunctionGate, options: FunctionOptions): FunctionGate =>
  options.public ? gate : (session) => !session.anonymous && gate(session)

/** Throws the 403 problem for a caller the gate refuses. */
export const requireGate = (name: string, gate: FunctionGate, session: Session) => {
  if (gate(session)) return
  throw forbidden('function-forbidden', `You may not call the function "${name}"`)
}

/** Throws the 403 problem for a caller the gate refuses, and the strong sign-in problem for one a `strongSignIn` function needs to confirm it's them. */
export const requireCaller = async (name: string, gate: FunctionGate, options: FunctionOptions, session: Session) => {
  requireGate(name, gate, session)
  if (options.public || !options.strongSignIn) return
  await requireStrongSignIn(session, options.strongSignIn === true ? strongSignInDefaultMinutes : (options.strongSignIn.minutes ?? strongSignInDefaultMinutes))
}
