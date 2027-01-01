import type { ParentRead, Scope } from '@protobase/query'
import type { FilterExpr, ResourceModel } from '@protobase/schema'
import { splitRelated, type RelatedTerm } from '@protobase/schema/internal'
import { HttpProblem } from './problem'
import { scopeAcross } from './read-scope'
import type { RequestAccess } from './request-access'

/** The `related()` terms of a list's filters, and how each is read under the caller's access in one organization. */
export type RelatedTerms = { terms: RelatedTerm[]; readIn: (access: RequestAccess) => Promise<ParentRead[]> }

/** The `related()` terms ANDed at the top of a filter. */
export const termsOf = (ast: FilterExpr | undefined) => (ast ? splitRelated(ast).terms : [])

// A term that keeps to a page names one page of one list, which no organization has a part of.
const paged = (terms: RelatedTerm[]): boolean => terms.some((term) => term.limit !== undefined || paged(termsOf(term.filter)))

// Undefined when the caller may not read there all a term names, so neither a match nor its absence tells them what
// their role there hides.
const termsThere = (access: RequestAccess, readIn: RelatedTerms['readIn']) =>
  readIn(access).catch((error: unknown) => {
    if (error instanceof HttpProblem && error.slug === 'invalid-filter') return undefined
    throw error
  })

/**
 * The scope of a list whose filters hold these terms, `own` being what they read in the caller's own organization. A
 * list across organizations (`access.others`) reads each term in every one of them, under the caller's access there and
 * for that organization's records alone; one whose terms the caller may not read is left out. A role that reads every
 * organization reads each term in all of them for the records of the rest. With a term that keeps to a page,
 * the list and its terms read the caller's own organization alone.
 */
export const relatedAcross = async (access: RequestAccess, full: ResourceModel, own: ParentRead[], { terms, readIn }: RelatedTerms): Promise<Scope> => {
  const others = paged(terms) ? [] : access.others ?? []
  const joined = (await Promise.all(others.map(async (other) => {
    const reads = await termsThere(other.access, readIn)
    // What a rule opens of none beside a read of every organization is matched with what that reads, whatever it reads itself
    return reads || access.session.everyOrganization ? [{ ...other, reads: reads ?? [] }] : []
  }))).flat()
  const scope = scopeAcross(access, full, joined)
  if (own.length === 0) return scope
  if (joined.length === 0) return { ...scope, parents: [...(scope.parents ?? []), ...own] }
  const tenant = full.fields[full.tenant!]!
  const { tenant: open } = access.session
  // Its own reads are for the organization that is open, and for the records of none it reads too, or with none open for all it reads
  const ownReads = (read: ParentRead) => [...(open === undefined ? [] : [{ value: open, read }]), ...(open === undefined || access.resolved.withoutOrganization ? [{ read }] : [])]
  const inEach = (read: ParentRead, i: number) => [...ownReads(read), ...joined.flatMap(({ tenant: value, reads }) => (reads[i] ? [{ value, read: reads[i] }] : []))]
  return { ...scope, parents: [...(scope.parents ?? []), ...own.map((read, i) => ({ ...read, related: { ...read.related!, across: { tenant, reads: inEach(read, i) } } }))] }
}
