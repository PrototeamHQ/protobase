import { f, l, resource, view, where, type AccessContext } from '@protobase/schema'

/** The admins' list of what waits for a person in the syncs. */
export const syncIssuesName = 'sync_issues'

/**
 * What waits for a person in the syncs, over the `sync.issues` view: resources whose sync stopped and rows that could
 * not be taken, of the resources the app still syncs (`synced`). Read-only: an entry goes by itself once it is over.
 */
export const syncIssues = (synced: readonly string[]) => {
  const admins = ({ user }: AccessContext) => (user?.roles?.includes('admin') ? where.in('resource', [...synced]) : false)
  return resource(syncIssuesName)
    .table('sync.issues')
    .fields({
      id: f.text().readOnly(),
      resource: f.text().readOnly(),
      kind: f.enum(['stopped', 'not_taken']).readOnly(),
      remote_key: f.text().optional().readOnly(),
      reason: f.text().optional().readOnly(),
      opened_at: f.timestamp().readOnly().sortable(),
    })
    .primaryKey((r) => r.id)
    .access({ list: admins, read: admins, create: () => false, update: () => false, delete: () => false })
}

export const syncIssuesView = view<ReturnType<typeof syncIssues>>(syncIssuesName)
  .names({ singular: 'Sync issue', plural: 'Sync issues' })
  .icon('refresh-cw-off')
  .title((r) => r.resource)
  .help('Syncs with another system that stopped, and rows of it that could not be taken, oldest first. An entry goes by itself once it is over.')
  .fields((r) => ({
    resource: r.resource.label('Resource'),
    kind: r.kind.label('What').valueLabels({ stopped: 'Sync stopped', not_taken: 'Row not taken' }).valueColors({ stopped: 'red', not_taken: 'amber' }),
    remote_key: r.remote_key.label('Id there'),
    reason: r.reason.label('Reason'),
    opened_at: r.opened_at.label('Since'),
  }))
  .list((r) => ({ columns: [r.kind, r.resource, r.remote_key, r.reason, r.opened_at], sort: [[r.opened_at, 'asc']] }))
  .layout((r) => [l.section('What happened', [r.kind, r.reason]), l.sidebar([r.resource, r.remote_key, r.opened_at])])
