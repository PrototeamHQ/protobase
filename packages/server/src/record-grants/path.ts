import { fitsKeyType, type KeyType, type KeyValue, type ResourceModel } from '@protobase/schema'
import { badRequest } from '../problem'
import type { Entry, Registry } from '../registry'

export type Key = KeyValue | KeyValue[]
export type Right = Key[]
export type Path = readonly Entry[]

/** Root first. A parent can group records without granting any actions of its own. */
export const ancestry = (leaf: ResourceModel, find: (name: string) => ResourceModel | undefined) => {
  const path = [leaf]
  while (path[0]!.recordGrants?.parent) {
    const child = path[0]!
    const name = child.recordGrants!.parent!
    const field = child.fields[name]
    const parent = field?.relation && find(field.relation.resource)
    if (!parent || field.relation!.columns.length !== parent.primaryKey.length) {
      throw new Error(`${child.name}.recordGrants needs an indexed relation to a known parent at "${name}"`)
    }
    const unmodeled = field.relation!.columns.filter((column) => !Object.values(child.fields).some((other) => !other.lookup && other.column === column))
    if (unmodeled.length) {
      throw new Error(`${child.name}.recordGrants needs a field for every column of its parent relation "${name}": add ${unmodeled.join(', ')}`)
    }
    if (path.includes(parent)) throw new Error(`Circular recordGrants parent at "${child.name}"`)
    path.unshift(parent)
  }
  return path
}

export const grantPath = (leaf: Entry, find: Registry['find']): Path =>
  ancestry(leaf.model, (name) => find(name)?.model).map(({ name }) => find(name)!)

const valid = (value: unknown, type: KeyType) => {
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
  if (typeof value !== 'string' || value.includes('\0') || !fitsKeyType(value, type)) return false
  if (type === 'uuid') return value === value.toLowerCase()
  if (type !== 'bigint') return true
  return value.length <= 20 && String(BigInt(value)) === value && BigInt.asIntN(64, BigInt(value)) === BigInt(value)
}

export const targetKey = (entry: Entry, key: unknown): KeyValue[] => {
  const parts = entry.keyTypes.length === 1 ? [key] : key
  if (!Array.isArray(parts) || parts.length !== entry.keyTypes.length || !entry.keyTypes.every((type, i) => valid(parts[i], type))) {
    throw badRequest('invalid-key', `Expected a ${entry.keyTypes.join(', ')} key for "${entry.name}"`)
  }
  return parts as KeyValue[]
}

export const namedKey = (entry: Entry, key: unknown) => {
  if (key === '*') throw badRequest('reserved-key', 'The key "*" is reserved for all records')
  return targetKey(entry, key)
}

export const parseRight = (registry: Registry, right: Right) => {
  const name = right.at(-3)
  const entry = typeof name === 'string' && registry.find(name)
  const last = right.at(-1)
  const action = typeof last === 'string' && last.startsWith('action:') && last.slice(7)
  if (!entry || !action || !entry.model.recordGrants?.actions.length || (action !== '*' && !entry.model.recordGrants.actions.includes(action))) {
    throw badRequest('invalid-right', 'Name a resource and a grantable action')
  }
  const path = grantPath(entry, registry.find)
  if (right.length !== path.length * 2 + 1 || path.some(({ name }, i) => right[2 * i] !== name)) {
    throw badRequest('invalid-right', 'Name each parent in order')
  }
  const keys = path.map((node, i) => right[2 * i + 1] === '*' ? undefined : namedKey(node, right[2 * i + 1]))
  return { entry, action, path, keys }
}
