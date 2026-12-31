import { f, l, resource, view, type AccessContext } from '@protobase/schema'
import { syncEvents } from './sync-log'

const admins = ({ user }: AccessContext) => user?.roles?.includes('admin') ?? false

/** The admins' log of the syncs (`sync.log`), read-only. `labels`: the sources' names as people read them, by their name in the config. */
export const syncLog = (labels: Readonly<Record<string, string>>) =>
  resource('sync_log')
    .table('sync.log')
    .fields({
      id: f.bigint().readOnly().sortable(),
      at: f.timestamp().readOnly(),
      source: f.text().readOnly(),
      event: f.enum(syncEvents).readOnly(),
      resource: f.text().optional().readOnly(),
      remote_key: f.text().optional().readOnly(),
      reason: f.text().optional().readOnly(),
    })
    .primaryKey((r) => r.id)
    .reader('system', { field: f.text(), reads: (r) => [r.source], compute: (rows) => rows.map(({ source }) => labels[String(source)] ?? String(source)) })
    .access({ list: admins, read: admins, create: () => false, update: () => false, delete: () => false })

export const syncLogView = view<ReturnType<typeof syncLog>>('sync_log')
  .names({ singular: 'Sync event', plural: 'Sync log' })
  .icon('list-checks')
  .title((r) => r.event)
  .help('When a sync with another system stopped and worked again, and the rows of it that could not be taken, newest first. What came from the other system is in the history of the record.')
  .fields((r) => ({
    at: r.at.label('When'),
    system: r.system.label('System'),
    source: r.source.label('Source'),
    event: r.event.label('What').valueLabels({ stopped: 'Sync stopped', recovered: 'Sync works again', not_taken: 'Row not taken' }).valueColors({ stopped: 'red', recovered: 'green', not_taken: 'amber' }),
    resource: r.resource.label('Resource'),
    remote_key: r.remote_key.label('Id there'),
    reason: r.reason.label('Reason'),
  }))
  .list((r) => ({ columns: [r.at, r.event, r.system, r.resource, r.remote_key, r.reason], sort: [[r.id, 'desc']] }))
  .layout((r) => [l.section('What happened', [r.event, r.reason]), l.sidebar([r.at, r.system, r.source, r.resource, r.remote_key])])
