import type { SyncRow } from '@protobase/schema'
import type { Synced } from './synced'

const isObject = (value: unknown): value is SyncRow => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Two rows as one, for fields that share a parent (`name.first` and `name.last`). */
export const merged = (a: SyncRow, b: SyncRow): SyncRow => {
  const both = { ...a }
  for (const [name, value] of Object.entries(b)) both[name] = isObject(both[name]) && isObject(value) ? merged(both[name], value) : value
  return both
}

const atPath = (path: string, value: unknown) => path.split('.').reduceRight<unknown>((inner, name) => ({ [name]: inner }), value) as SyncRow

/** The changed fields as the source's row has them. */
export const sourceBody = ({ sync }: Synced, changes: Readonly<Record<string, unknown>>): SyncRow =>
  Object.entries(changes).reduce<SyncRow>((body, [name, value]) => {
    const rule = sync.map[name]!
    if (typeof rule === 'object' && rule.to) return merged(body, rule.to(value))
    // What has neither a path nor a `to` is not sent back, which the model sees to (`pushed`).
    return merged(body, atPath((typeof rule === 'object' ? rule.from : rule) as string, value))
  }, {})
