import { f, l, resource, view, type AccessContext } from '@protobase/schema'
import { recordUrls, whoAre, type SyncLists } from './list-readers'
import { syncEvents } from './sync-log'

const admins = ({ user }: AccessContext) => user?.roles?.includes('admin') ?? false

/** The admins' log of the syncs (`sync.log`), read-only: what became of each change made here, and what went wrong. */
export const syncLog = (lists: SyncLists) =>
  resource('sync_log')
    .table('sync.log')
    .fields({
      id: f.bigint().readOnly().sortable(),
      at: f.timestamp().readOnly(),
      source: f.text().readOnly(),
      event: f.enum(syncEvents).readOnly(),
      resource: f.text().optional().readOnly().filterable(),
      record_key: f.text().optional().readOnly().filterable(),
      field: f.text().optional().readOnly(),
      remote_key: f.text().optional().readOnly(),
      old_value: f.json().optional().readOnly(),
      new_value: f.json().optional().readOnly(),
      source_value: f.json().optional().readOnly(),
      actor: f.text().optional().readOnly(),
      attempt: f.integer().optional().readOnly(),
      transaction: f.bigint().optional().readOnly(),
      refusal: f.enum(['invalid', 'forbidden', 'gone', 'failing']).optional().readOnly(),
      reason: f.text().optional().readOnly(),
    })
    .primaryKey((r) => r.id)
    .reader('system', { field: f.text(), reads: (r) => [r.source], compute: (rows) => rows.map(({ source }) => lists.labels[String(source)] ?? String(source)) })
    .reader('change_url', { field: f.text().optional(), reads: (r) => [r.resource, r.record_key, r.transaction], compute: (rows) => recordUrls(rows, lists) })
    .reader('actor_name', { field: f.text().optional(), reads: (r) => [r.actor], compute: (rows) => whoAre(rows.map((one) => one.actor), lists) })
    .access({ list: admins, read: admins, create: () => false, update: () => false, delete: () => false })

export const syncLogView = view<ReturnType<typeof syncLog>>('sync_log')
  .names({ singular: 'Sync event', plural: 'Sync log' })
  .icon('list-checks')
  .title((r) => r.event)
  .help('What became of each change made here on its way to the other system, who settled a conflict, the rows of it that could not be taken, and when a sync stopped and worked again, newest first. What came from the other system is in the history of the record.')
  .fields((r) => ({
    at: r.at.label('When'),
    system: r.system.label('System'),
    source: r.source.label('Source'),
    event: r.event.label('What')
      .valueLabels({ sent: 'Sent', accepted: 'Accepted', refused: 'Refused', held: 'Waits', conflict: 'Changed on both sides', kept_ours: 'Kept the value here', kept_theirs: 'Took the value there', same: 'Already the same', over: 'Conflict gone', lost: 'Record deleted there', withdrawn: 'Withdrawn', ignored: 'Ignored', not_taken: 'Row not taken', stopped: 'Sync stopped', recovered: 'Sync works again' })
      .valueColors({ sent: 'neutral', accepted: 'green', refused: 'red', held: 'amber', conflict: 'amber', kept_ours: 'neutral', kept_theirs: 'neutral', same: 'neutral', over: 'neutral', lost: 'red', withdrawn: 'neutral', ignored: 'neutral', not_taken: 'amber', stopped: 'red', recovered: 'green' }),
    resource: r.resource.label('Resource'),
    record_key: r.record_key.label('Record key'),
    change_url: r.change_url.label('Change').format('url', { text: '{{resource}} {{record_key}}' }),
    field: r.field.label('Field'),
    remote_key: r.remote_key.label('Id there'),
    old_value: r.old_value.label('Before'),
    new_value: r.new_value.label('Value here'),
    source_value: r.source_value.label('Value there'),
    actor: r.actor.label('User id'),
    actor_name: r.actor_name.label('Who'),
    attempt: r.attempt.label('Attempt'),
    transaction: r.transaction.label('Transaction'),
    refusal: r.refusal.label('Why refused').valueLabels({ invalid: 'Value rejected', forbidden: 'Not allowed', gone: 'Record is gone', failing: 'Fails each time' }),
    reason: r.reason.label('Reason'),
  }))
  .list((r) => ({ columns: [r.at, r.event, r.system, r.resource, r.change_url, r.field, r.new_value, r.source_value, r.actor_name, r.reason, r.remote_key], sort: [[r.id, 'desc']] }))
  .layout((r) => [
    l.section('What happened', [r.event, r.refusal, r.reason, r.change_url]),
    l.section('Values', [r.field, r.old_value, r.new_value, r.source_value]),
    l.sidebar([r.at, r.actor_name, r.actor, r.system, r.source, r.resource, r.record_key, r.remote_key, r.attempt, r.transaction]),
  ])
