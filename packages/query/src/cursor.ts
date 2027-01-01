import type { CheckedFilter } from '@protobase/schema'
import { fromBase64Url, toBase64Url } from '@protobase/schema/internal'
import { QueryError } from './errors'
import { filterFingerprint } from './filter-fingerprint'
import type { Scope } from './scope'
import { sortSignature, type SortKey } from './sort'

type Cell = string | null
type Payload = { s: string[]; v: Cell[]; f?: string }

const invalidCursor = () => new QueryError('invalid_cursor', 'Cursor is malformed or does not match the requested sort and filter')

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string')

const isCellList = (value: unknown): value is Cell[] =>
  Array.isArray(value) && value.every(item => item === null || typeof item === 'string')

/**
 * Opaque cursor: the sort signature plus the row's sort values as text (so timestamps and bigints round-trip exactly,
 * null for NULL values), and a fingerprint of the filter and its `related()` terms when there are any, so a cursor only
 * continues the list it came from (AIP-158). The JSON is UTF-8 encoded before base64url, so any text value survives.
 * `values` may be a prefix of the sort keys; such a boundary cursor is produced by scroll anchors.
 */
export const encodeCursor = (keys: SortKey[], values: Cell[], filter?: CheckedFilter, scope?: Scope) => {
  const fingerprint = filterFingerprint(filter, scope)
  const payload: Payload = { s: sortSignature(keys).slice(0, values.length), v: values, ...(fingerprint && { f: fingerprint }) }
  return toBase64Url(new TextEncoder().encode(JSON.stringify(payload)))
}

export const decodeCursor = (cursor: string, keys: SortKey[], filter?: CheckedFilter, scope?: Scope) => {
  const payload = parse(cursor)
  const signature = sortSignature(keys)
  const prefixOk = payload.s.length === payload.v.length && payload.s.every((part, i) => part === signature[i])
  const lengthOk = payload.v.length === keys.length || payload.v.length === 1
  const filterOk = (payload.f ?? '') === filterFingerprint(filter, scope)
  if (!prefixOk || !lengthOk || !filterOk) throw invalidCursor()
  return payload.v
}

const parse = (cursor: string): Payload => {
  const payload = parseJson(cursor)
  if (typeof payload !== 'object' || payload === null) throw invalidCursor()
  const { s, v, f } = payload as Record<string, unknown>
  if (!isStringList(s) || !isCellList(v) || (f !== undefined && typeof f !== 'string')) throw invalidCursor()
  return { s, v, ...(f !== undefined && { f }) }
}

/** atob throws DOMException (InvalidCharacterError) and TextDecoder/JSON throw TypeError/SyntaxError on garbage. */
const parseJson = (cursor: string): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(fromBase64Url(cursor)))
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError || error instanceof DOMException) throw invalidCursor()
    throw error
  }
}
