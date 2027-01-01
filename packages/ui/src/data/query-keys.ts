import type { QueryClient } from '@tanstack/react-query'
import type { PlanRead } from '@protobase/layout'
import { parseFilter, type FilterExpr } from '@protobase/schema'
import { splitRelated } from '@protobase/schema/internal'

export const keys = {
  meta: ['meta'] as const,
  /** The role the session acts with and the roles it may switch to. */
  activeRole: ['session', 'active-role'] as const,
  /** The organization the session works in and the person's organizations. */
  organizations: ['session', 'organizations'] as const,
  /** The members of the organization `id`, with their roles, for its members page. */
  organizationMembers: (id: string) => ['session', 'members', id] as const,
  /** The invitations for the signed-in person's own address. */
  myInvitations: ['session', 'my-invitations'] as const,
  /** A source's `/meta`, as far as the app draws it: its URL, and the resources the app lists for it. */
  sourceMeta: (url: string, resources: readonly string[]) => ['source-meta', url, resources.join(',')] as const,
  /** Every `/meta` query of the source at `url`. */
  sourceMetas: (url: string) => ['source-meta', url] as const,
  list: (resource: string, filter: string, orderBy: string, pageSize: number, startToken: string) =>
    ['list', resource, filter, orderBy, pageSize, startToken] as const,
  page: (resource: string, filter: string, orderBy: string, pageSize: number, page: number) =>
    ['page', resource, filter, orderBy, pageSize, page] as const,
  /** Every `page` of one list. */
  pages: (resource: string, filter: string, orderBy: string) => ['page', resource, filter, orderBy] as const,
  /** A sidebar group's records; starts with `list`, so invalidating a resource's lists refreshes it too. */
  navRecent: (resource: string, filter: string, orderBy: string, pageSize: number, fields: readonly string[]) => ['list', resource, filter, orderBy, pageSize, 'nav-recent', fields] as const,
  /** The record the app opens at `/` in `organization` (`''` without), found by its sidebar entry's `nav.start` (`useStartAddress`). */
  startRecord: (resource: string, filter: string, orderBy: string, organization: string) => ['list', resource, filter, orderBy, 'start-record', organization] as const,
  /** Every reaction to a page of a conversation's messages; starts with `list`, so it refreshes with the reactions' lists. */
  reactionsOf: (resource: string, filter: string) => ['list', resource, filter, 'reactions-of'] as const,
  /** Every file of a page of a conversation's messages; starts with `list`, so it refreshes with the files' lists. */
  attachmentsOf: (resource: string, filter: string) => ['list', resource, filter, 'attachments-of'] as const,
  /** Every card of a page of a conversation's messages; starts with `list`, so it refreshes with the cards' lists. */
  cardsOf: (resource: string, filter: string) => ['list', resource, filter, 'cards-of'] as const,
  first: (resource: string, filter: string, orderBy: string) => ['first-page', resource, filter, orderBy] as const,
  record: (resource: string, key: string) => ['record', resource, key] as const,
  /** The picture an API function draws for an `Image` block, at a size and theme. */
  image: (name: string, query: Record<string, string>) => ['image', name, query] as const,
  /** What a list row knows of a record, which its page shows until the record has loaded. */
  recordPreview: (resource: string, key: string) => ['record-preview', resource, key] as const,
  /** A record's changes on their way to the system it is synced with; starts with `record`, so refreshing the record refreshes them too. */
  recordSync: (resource: string, key: string) => ['record', resource, key, 'sync'] as const,
  /** The change one transaction made of a record. */
  historyChange: (resource: string, key: string, transaction: string) => ['record', resource, key, 'history', 'change', transaction] as const,
  /** A record's changes; starts with `record`, so refreshing the record refreshes them too. */
  history: (resource: string, key: string, pageSize: number) => ['record', resource, key, 'history', pageSize] as const,
  /** The resources whose sync stopped. */
  syncStatus: () => ['sync-status'] as const,
  /** A record's comments; starts with `record`, so refreshing the record refreshes them too. */
  comments: (resource: string, key: string) => ['record', resource, key, 'comments'] as const,
  /** The people a comment on a record may mention whose name contains `query`. */
  facets: (resource: string, field: string, filter: string, labelResource?: string) =>
    ['facets', resource, field, filter, ...(labelResource ? [batchesPart([{ resource: labelResource }])] : [])] as const,
  series: (resource: string, field: string, range: string, granularity: string, filter: string) =>
    ['series', resource, field, range, granularity, filter] as const,
  aggregate: (resource: string, params: string) => ['aggregate', resource, params] as const,
  histogram: (resource: string, field: string, buckets: number, filter: string) => ['histogram', resource, field, buckets, filter] as const,
  /** The records or buckets a map shows; `filter` holds its bounding box. */
  map: (resource: string, position: string, zoom: number, filter: string, orderBy: string) => ['map', resource, position, zoom, filter, orderBy] as const,
  /** The fields a record pointed at is read with for its view to derive its title. */
  titleRow: (resource: string, id: string, fields: string) => ['title-row', resource, id, fields] as const,
  labels: (resource: string, ids: readonly string[]) => ['labels', resource, ids] as const,
  count: (resource: string, filter: string) => ['count', resource, filter] as const,
  /**
   * A read of a page's read plan, as its address filled it, and every resource it reads: its own, then those of the
   * reads its `related()` terms carry.
   */
  planRead: (resources: readonly string[], read: PlanRead) => ['plan', resources[0]!, resources, read] as const,
  /** How many rows an export of the list would hold, exactly up to 10,000; starts with `list`, so it refreshes with the list. */
  exportCount: (resource: string, filter: string) => ['list', resource, filter, 'export-count'] as const,
  firstRecord: (resource: string, filter: string, orderBy: string) => ['first-record', resource, filter, orderBy] as const,
  pathValue: (resource: string, key: string, path: string) => ['path-value', resource, key, path] as const,
  /** Everything of the signed-in user's notification history. */
  inbox: ['inbox'] as const,
  /** How many of the user's notifications are unread. */
  inboxUnread: ['inbox', 'unread'] as const,
  /** The pages of the user's notification history. */
  inboxPages: ['inbox', 'pages'] as const,
  /** The people of the organization the session of this user works in (`useMembers`). */
  members: (userId: string) => ['members', userId] as const,
  /** The statuses of everyone who shares an organization with this user (`useStatuses`). */
  statuses: (userId: string) => ['statuses', userId] as const,
  /** This user's own status (`useOwnStatus`). */
  ownStatus: (userId: string) => ['statuses', userId, 'own'] as const,
  /** The calls ringing the signed-in user (`useRings`). */
  rings: ['call-rings'] as const,
  /** A record's calls, as its call mark shows them (`useRecordCalls`). */
  recordCalls: (resource: string, key: string) => ['record-calls', resource, key] as const,
  /** The app's workflow trigger and step types, as the workflow editor reads them (`useWorkflowTypes`). */
  workflowTypes: ['workflow-types'] as const,
  /** A workflow run's trace, as its page reads it (`useRunSteps`). */
  workflowRunTrace: (runId: string) => ['workflow-run-trace', runId] as const,
  /** A public form, as `/-/forms/<name>` draws it. */
  publicForm: (name: string, about = '', submission = '') => ['public-form', name, about, submission] as const,
  formList: (about = '') => ['form-list', about] as const,
}

/**
 * What a list's key ends with when `useLiveList` follows its query on a topic of its own: `live` and its interval, after
 * the list's own parts, its fields as text and its labels if it names any (`listPagesQuery`).
 */
export const liveListMark = 'live'

/**
 * Whether a query is a list `useLiveList` follows on a topic of its own, which keeps itself current: by the whole shape
 * of its key, so a list whose fields or labels hold `live` is none.
 */
export const isLiveList = (key: readonly unknown[]) => {
  if (key[0] !== 'list' || typeof key[6] !== 'string') return false
  const mark = typeof key[7] === 'object' && key[7] !== null ? 8 : 7
  return key.length === mark + 2 && key[mark] === liveListMark && typeof key[mark + 1] === 'number'
}

/**
 * The part of a key that names what a page of records reads beside them in batches (`PageBatch`): the batches as text,
 * which keep pages of other cards apart, and the resources they read, which a write to one of them refreshes.
 */
export const batchesPart = (batches: ReadonlyArray<{ resource: string }>) => ({ batches: JSON.stringify(batches), batchReads: [...new Set(batches.map((batch) => batch.resource))].sort() })

const batchReadsOf = (part: unknown): readonly string[] => (typeof part === 'object' && part !== null && 'batchReads' in part && Array.isArray(part.batchReads) ? (part.batchReads as string[]) : [])

const relatedReads = (ast: FilterExpr): string[] => splitRelated(ast).terms.flatMap((term) => [term.resource, ...(term.filter ? relatedReads(term.filter) : [])])

// The resources the filter of a list, its count or its facets reads through its `related()` terms, wherever the key holds it
const filterReads = (key: readonly unknown[]) =>
  key.flatMap((part) => {
    if (typeof part !== 'string' || !part.includes('related(')) return []
    const parsed = parseFilter(part)
    return parsed.ok && parsed.ast ? relatedReads(parsed.ast) : []
  })

/**
 * Whether a query reads one of `resources`: one keyed by it, one whose filter or planned read reads it through a
 * `related()` term, or a page of records whose batches read it.
 */
export const readsResource = (key: readonly unknown[], resources: ReadonlySet<string>) =>
  resources.has(key[1] as string) || filterReads(key).some((resource) => resources.has(resource)) || (key[0] === 'plan' && (key[2] as readonly string[]).some((resource) => resources.has(resource))) || key.some((part) => batchReadsOf(part).some((resource) => resources.has(resource)))

/** Refresh dependent reads together. Writes that already updated the record cache can leave records alone. */
export const invalidateResource = (client: QueryClient, resources: readonly string[], { includeRecord = false } = {}) => {
  const changed = new Set(resources)
  return client.invalidateQueries({ predicate: ({ queryKey }) => (includeRecord || queryKey[0] !== 'record') && readsResource(queryKey, changed) })
}
