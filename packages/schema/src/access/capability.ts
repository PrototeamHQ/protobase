/** A built-in record operation; `read` covers listing too. */
export type CapabilityAction = 'read' | 'create' | 'update' | 'delete'

/** The rows a scoped capability narrows to: the user's own (`.own`) or their team's (`.team`), by the resource's owner field. */
export type CapabilityScope = 'own' | 'team'

/** The scope that reads a resource's records in every organization, and those of none: `tickets.read.all_organizations`. */
export const allOrganizations = 'all_organizations'

/**
 * Reading a resource's records in every organization, and those of none. A role holds it only by this name, never
 * through `*` or another wildcard, and it grants no write.
 */
export type AllOrganizationsCapability<Name extends string = string> = `${Name}.read.${typeof allOrganizations}`

declare const declaredAction: unique symbol

/** A declared app action, as a capability string from a resource's `actionCapability()`. */
export type ActionCapability<Name extends string = string, Action extends string = string> =
  `${Name}.${Action}` & {
    /** Distinguishes a declared action from an arbitrary capability string at compile time. */
    readonly [declaredAction]: true
  }

/**
 * `<resource|area>.<action>[.<scope>]` with `*` wildcards, or `*` alone. Pass the names as the
 * type parameter of `defineRoles` to make unknown names compile-time errors.
 */
export type Capability<Name extends string = string> =
  | '*'
  | ActionCapability<Name>
  | `${Name | '*'}.${CapabilityAction | '*'}`
  | `${Name | '*'}.${CapabilityAction | '*'}.${CapabilityScope | '*'}`
  | AllOrganizationsCapability<Name>

/**
 * A capability without wildcards, `<resource|area>.<action>[.<scope>]`: what `roles.has` and `roles.can` ask for, since a
 * wildcard there would be granted by any one of the capabilities it stands for.
 */
export type ExactCapability<Name extends string = string> =
  | ActionCapability<Name>
  | `${Name}.${CapabilityAction}`
  | `${Name}.${CapabilityAction}.${CapabilityScope}`

/** The rows a held capability grants: all of them, or those of a scope. */
export type Grant = 'all' | CapabilityScope

const pattern = /^(\*|[A-Za-z][A-Za-z0-9_]*)\.(\*|[A-Za-z][A-Za-z0-9_]*)(?:\.(\*|own|team|all_organizations))?$/
const identifier = /^[A-Za-z][A-Za-z0-9_]*$/
const builtInActions: readonly string[] = ['read', 'create', 'update', 'delete']

export const isCustomAction = (action: string) => action !== '*' && !builtInActions.includes(action)

export const checkActionLabels = (resource: string, actions: Readonly<Record<string, string>>) => {
  for (const [action, label] of Object.entries(actions)) {
    if (!identifier.test(resource) || !identifier.test(action) || !isCustomAction(action)) {
      throw new Error(`Resource "${resource}" cannot declare "${action}" as an action capability: use a capability name other than read, create, update or delete`)
    }
    if (typeof label !== 'string' || label.trim() === '') {
      throw new Error(`Resource "${resource}" must give action "${action}" a label`)
    }
  }
}

export type ParsedCapability = { name: string; action: string; scope?: string }

/** Parses and validates a capability string; throws on anything that is not one. */
export const parseCapability = (capability: string): ParsedCapability => {
  if (capability === '*') return { name: '*', action: '*' }
  const match = pattern.exec(capability)
  if (!match || (isCustomAction(match[2]!) && (match[1] === '*' || match[3] !== undefined))) {
    throw new Error(`Invalid capability "${capability}": expected <resource|area>.<read|create|update|delete|*>[.<own|team|*>], <resource>.<declared action> or "*"`)
  }
  if (match[3] === allOrganizations && (match[1] === '*' || match[2] !== 'read')) {
    throw new Error(`Invalid capability "${capability}": reading every organization is granted for one named resource, as <resource>.read.${allOrganizations}`)
  }
  return { name: match[1]!, action: match[2]!, scope: match[3] }
}

/** Parses a capability that `has` or `can` asks for; throws on a wildcard, which would mean "any of", not "all of". */
export const parseExactCapability = (capability: string): ParsedCapability => {
  const parsed = parseCapability(capability)
  if (parsed.scope === allOrganizations) {
    throw new Error(`"${capability}" is granted to a role, not asked for: the server applies it to the role's reads. Ask for "${parsed.name}.read" instead`)
  }
  if ([parsed.name, parsed.action, parsed.scope].includes('*')) {
    throw new Error(`"${capability}" has a wildcard, which any one capability it covers would grant: ask for each capability, or use roles.holds(user, "${capability}") to need all of them`)
  }
  return parsed
}

const matches = (pattern: string, value: string) => pattern === '*' || pattern === value

/**
 * The scopes with which `held` grants `wanted`'s resource and action. An unscoped (or `.*`)
 * capability grants everything, as `.all_organizations` does in the organization a request works in; `.own` and
 * `.team` narrow to rows. Reading every organization is granted by its own name alone.
 */
export const grantsOf = (held: string, wanted: ParsedCapability): Grant[] => {
  const have = parseCapability(held)
  if (wanted.scope === allOrganizations && (have.scope !== allOrganizations || have.name !== wanted.name)) return []
  if (!matches(have.name, wanted.name) && wanted.name !== '*') return []
  if (!matches(have.action, wanted.action) && wanted.action !== '*') return []
  if (have.scope === undefined || have.scope === '*' || have.scope === allOrganizations) return ['all']
  return [have.scope as Grant]
}

const covers = (held: string | undefined, wanted: string | undefined) => held === '*' || held === wanted

/**
 * Whether `held` grants all of `wanted`: each of its parts is `*` or the same, and a wanted capability without a scope
 * needs one without a scope (or `.*`). So `*` and `vms.*` hold `vms.*`, while `vms.read` or `*.read` do not. Reading
 * every organization is held by its own name alone, and holds reading the organization a request works in.
 */
export const holdsAll = (held: string, wanted: string) => {
  const have = parseCapability(held)
  const want = parseCapability(wanted)
  if (want.scope === allOrganizations) return held === wanted
  const unscoped = have.scope === undefined || have.scope === allOrganizations
  return covers(have.name, want.name) && covers(have.action, want.action) && (unscoped || covers(have.scope, want.scope))
}
