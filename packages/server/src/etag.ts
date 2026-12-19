import { sql, type Expression, type SqlBool } from 'kysely'
import { sha256Hex, stableJson } from './hash'
import type { Entry, EtagSource } from './registry'
import { columnId, etagAlias } from './sql-parts'
import type { Row } from './types'

/**
 * The version of a row. With a version or `updated_at` column it is a hash of that column's exact text (so a hidden column's
 * value is never shown, yet every change moves it), as `textHash` computes it in the database; without one it is a hash
 * of the exposed fields, which are only the fields the caller may read, so a change to a hidden field cannot be
 * detected. Lookup fields are left out: they are the linked records', which a write of this one neither reads nor
 * changes; so are reader fields, which are the caller's and stored nowhere.
 */
export const etagOf = async (entry: Entry, raw: Row, exposed: Row) => {
  const hash = async (text: string) => (await sha256Hex(text)).slice(0, 32)
  if (entry.etag) return `"${etagPrefix(entry.etag)}${await hash(String(raw[etagAlias]))}"`
  const own = Object.fromEntries(Object.entries(exposed).filter(([name]) => !Object.hasOwn(entry.model.lookups ?? {}, name) && !Object.hasOwn(entry.model.readers ?? {}, name)))
  return `"h${await hash(stableJson(own))}"`
}

/**
 * The hash `etagOf` takes of an ETag column's text, computed in the database: the first 32 hex digits of its SHA-256,
 * of the text `null` for a NULL, as `etagOf` reads one.
 */
export const textHash = (value: Expression<unknown>) => sql<string>`left(encode(sha256(convert_to(coalesce(${value}::text, 'null'), 'UTF8')), 'hex'), 32)`

const etagPrefix = (etag: EtagSource) => (etag.kind === 'version' ? 'v' : 't')

const tags = (header: string) => header.split(',').map((tag) => tag.trim().replace(/^W\//, ''))

/** Whether `ifMatch` names any version (`*`) rather than one the caller read. */
export const anyVersion = (ifMatch: string) => tags(ifMatch).includes('*')

/** Whether a statement can check `ifMatch` itself (`ifMatchCondition`): `*`, or a table with an ETag column. */
export const ifMatchCheckable = (entry: Entry, ifMatch: string) => anyVersion(ifMatch) || entry.etag !== undefined

/**
 * `ifMatch` as conditions of a statement on the row: none for `*`, otherwise its ETag column hashing (`textHash`) to
 * one of the tags sent. Only for an entry `ifMatchCheckable` accepts.
 */
export const ifMatchCondition = (entry: Entry, ifMatch: string) => {
  const listed = tags(ifMatch)
  if (listed.includes('*')) return []
  const etag = entry.etag!
  const prefix = `"${etagPrefix(etag)}`
  const hashes = listed.filter((tag) => tag.startsWith(prefix) && tag.endsWith('"')).map((tag) => tag.slice(prefix.length, -1))
  if (hashes.length === 0) return [sql<SqlBool>`false`]
  return [sql<SqlBool>`${textHash(columnId(etag.field))} in (${sql.join(hashes)})`]
}

/** If-Match comparison: `*` or any listed tag equal to the current one. */
export const ifMatchSatisfied = (header: string, etag: string) => {
  const listed = tags(header)
  return listed.includes('*') || listed.includes(etag)
}

export const ifNoneMatchSatisfied = (header: string, etag: string) => ifMatchSatisfied(header, etag)
