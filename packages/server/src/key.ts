import type { Context } from 'hono'
import { decodeKey, encodeKey } from '@protobase/schema/internal'
import { badRequest } from './problem'
import type { Entry } from './registry'

/** Decodes key text (`a,b` for composite keys, parts percent-encoded). decodeKey is a pure parser: every error it throws is a malformed key. */
export const decodeKeyText = (entry: Entry, raw: string): (string | number)[] => {
  try {
    const key = decodeKey(raw, entry.keyTypes)
    return Array.isArray(key) ? key : [key]
  } catch {
    throw badRequest('invalid-key', `"${raw}" is not a valid ${entry.name} key`)
  }
}

const bounds = { integer: 2n ** 31n, bigint: 2n ** 63n }

// Whether a decoded part is written the one way the database writes it, and is a value its column can hold
const isCanonical = (part: string | number, type: Entry['keyTypes'][number]) => {
  if (type === 'text') return !String(part).includes('\0')
  if (type === 'uuid') return String(part).toLowerCase() === part
  const value = BigInt(part)
  return String(value) === String(part) && value >= -bounds[type] && value < bounds[type]
}

/**
 * The key `raw` is, when it is written as the record API writes that record's own, so `07` is no key of record 7 and
 * text kept of a key compares with others; `undefined` for anything else, which a query would fail on.
 */
export const canonicalKey = ({ keyTypes }: Pick<Entry, 'keyTypes'>, raw: string): (string | number)[] | undefined => {
  let key: (string | number)[]
  try {
    const decoded = decodeKey(raw, keyTypes)
    key = Array.isArray(decoded) ? decoded : [decoded]
  } catch {
    // decodeKey is a pure parser: every error it throws is a malformed key
    return
  }
  return encodeKey(key) === raw && key.every((part, index) => isCanonical(part, keyTypes[index]!)) ? key : undefined
}

/**
 * The key from the `:key` path segment, minus a custom method `suffix` such as `:undelete`. A single key is Hono's decoded
 * param; composite parts stay percent-encoded so an encoded comma inside a part survives.
 */
export const keyFromPath = (c: Context, entry: Entry, suffix = '') => {
  const segment = entry.keyTypes.length === 1 ? c.req.param('key')! : new URL(c.req.url).pathname.split('/').pop()!
  return decodeKeyText(entry, suffix && segment.endsWith(suffix) ? segment.slice(0, -suffix.length) : segment)
}
