import type { CheckedFilter } from '@protobase/schema'
import type { Scope } from './scope'

// The `related()` terms of a read, which leave the filter for its scope, with the page each keeps to; a cursor continues
// only the list that held them.
const relatedTerms = (scope?: Scope): unknown[] =>
  (scope?.parents ?? []).flatMap(({ field, parent, related }) => {
    if (!related) return []
    const page = related.page && { keys: related.page.keys, limit: related.page.limit, after: related.page.after }
    return [{ column: field.column, resource: parent?.model.name, key: parent?.key.column, subfilter: related.filter, ...(related.negated && { negated: true }), ...(page && { page }), terms: relatedTerms(parent?.scope) }]
  })

/** The filter's structure without source spans, each field named by its column, so equal filters match however they were written. */
const canonical = (filter: unknown) =>
  JSON.stringify(filter, (key, value: unknown) => {
    if (key === 'span') return undefined
    if (key === 'field') return (value as { column: string }).column
    return value
  })

/** cyrb53, a fast 53-bit string hash; the fingerprint guards against mistakes, not forgery. */
const hash = (text: string) => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** What a read keeps to, as text: equal for two reads that filter the same rows, however their filters were written. */
export const readIdentity = (filter: CheckedFilter | undefined, scope?: Scope) => canonical({ filter, terms: relatedTerms(scope), within: scope?.within })

/** A short fingerprint of the filter a cursor was issued for and what its scope narrows it by; empty without either. */
export const filterFingerprint = (filter: CheckedFilter | undefined, scope?: Scope) => {
  const terms = relatedTerms(scope)
  if (terms.length > 0 || scope?.within) return hash(canonical({ filter, terms, within: scope?.within }))
  return filter ? hash(canonical(filter)) : ''
}
