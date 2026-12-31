import { f, l, resource, view, where, type AccessContext } from '@protobase/schema'
import { recordUrls, whoAre, type SyncLists } from './list-readers'

/** The admins' list of what waits for a person in the syncs. */
export const syncIssuesName = 'sync_issues'

const kinds = ['conflict', 'invalid', 'forbidden', 'gone', 'failing', 'not_taken', 'stopped'] as const

/**
 * What waits for a person in the syncs, over the `sync.issues` view: changes made here that the source changed too or
 * did not take, rows that could not be taken, and resources whose sync stopped, of the resources the app still syncs
 * (`synced`). Read-only: a change is settled on its record's page, and an entry goes by itself once it is over.
 */
export const syncIssues = (synced: readonly string[], lists: SyncLists) => {
  const admins = ({ user }: AccessContext) => (user?.roles?.includes('admin') ? where.in('resource', [...synced]) : false)
  return resource(syncIssuesName)
    .table('sync.issues')
    .fields({
      id: f.text().readOnly(),
      resource: f.text().readOnly(),
      kind: f.enum(kinds).readOnly(),
      remote_key: f.text().optional().readOnly(),
      record_key: f.text().optional().readOnly(),
      field: f.text().optional().readOnly(),
      reason: f.text().optional().readOnly(),
      old_value: f.json().optional().readOnly(),
      new_value: f.json().optional().readOnly(),
      source_value: f.json().optional().readOnly(),
      changed_by: f.text().optional().readOnly(),
      changed_at: f.timestamp().optional().readOnly(),
      source_by: f.text().optional().readOnly(),
      source_at: f.timestamp().optional().readOnly(),
      opened_at: f.timestamp().readOnly().sortable(),
    })
    .primaryKey((r) => r.id)
    .reader('record_url', { field: f.text().optional(), reads: (r) => [r.resource, r.record_key], compute: (issues) => recordUrls(issues, lists) })
    .reader('changed_by_name', { field: f.text().optional(), reads: (r) => [r.changed_by], compute: (issues) => whoAre(issues.map((one) => one.changed_by), lists) })
    .access({ list: admins, read: admins, create: () => false, update: () => false, delete: () => false })
}

export const syncIssuesView = view<ReturnType<typeof syncIssues>>(syncIssuesName)
  .names({ singular: 'Sync issue', plural: 'Sync issues' })
  .icon('refresh-cw-off')
  .title((r) => r.resource)
  .help('Changes made here that the other system changed too or did not take, rows of it that could not be taken, and syncs that stopped, oldest first. Open the record to choose which value stays. An entry goes by itself once it is over.')
  .fields((r) => ({
    resource: r.resource.label('Resource'),
    kind: r.kind.label('What')
      .valueLabels({ conflict: 'Changed on both sides', invalid: 'Value rejected', forbidden: 'Not allowed', gone: 'Record is gone', failing: 'Fails each time', not_taken: 'Row not taken', stopped: 'Sync stopped' })
      .valueColors({ conflict: 'amber', invalid: 'red', forbidden: 'red', gone: 'red', failing: 'red', not_taken: 'amber', stopped: 'red' }),
    record_key: r.record_key.label('Record key'),
    record_url: r.record_url.label('Record').format('url', { text: '{{resource}} {{record_key}}' }),
    field: r.field.label('Field'),
    remote_key: r.remote_key.label('Id there'),
    reason: r.reason.label('Reason'),
    old_value: r.old_value.label('Before'),
    new_value: r.new_value.label('Value here'),
    source_value: r.source_value.label('Value there'),
    changed_by: r.changed_by.label('User id'),
    changed_by_name: r.changed_by_name.label('Changed by'),
    changed_at: r.changed_at.label('Changed'),
    source_by: r.source_by.label('Changed there by'),
    source_at: r.source_at.label('Changed there'),
    opened_at: r.opened_at.label('Since'),
  }))
  .list((r) => ({ columns: [r.kind, r.resource, r.record_url, r.field, r.new_value, r.source_value, r.changed_by_name, r.reason, r.remote_key, r.opened_at], sort: [[r.opened_at, 'asc']] }))
  .layout((r) => [
    l.section('What happened', [r.kind, r.reason, r.record_url]),
    l.section('Values', [r.field, r.old_value, r.new_value, r.source_value]),
    l.sidebar([r.resource, r.record_key, r.remote_key, r.changed_by_name, r.changed_by, r.changed_at, r.source_by, r.source_at, r.opened_at]),
  ])
