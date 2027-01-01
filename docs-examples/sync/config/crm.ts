import { syncSource, type SyncPosition } from '@protobase/schema'

export const crm = syncSource({
  name: 'crm',
  label: 'CRM',
  url: 'https://crm.example.com/api',
  every: '1 minute',
  headers: () => ({ authorization: `Bearer ${process.env.CRM_TOKEN}` }),
  // Who has an account on both sides, by their address.
  users: { path: 'users', rows: 'data', id: 'id', email: 'email', name: 'name' },
  // A link to the change here, in a field made for it there.
  stamp: ({ url }) => ({ custom: { modified_in: url } }),
})

// How this system's lists are asked: 100 rows a page, going on after the last row by a time and its id.
const after = (time: string, { last }: SyncPosition) => ({ limit: 100, ...(last && { after_time: last[time], after_id: last.id }) })

export const lists = {
  rows: 'data',
  key: { from: 'id', into: 'external_id' },
  everything: (at: SyncPosition) => ({ sort: '-created_at', ...after('created_at', at) }),
  changed: (at: SyncPosition) => ({ sort: 'updated_at', updated_since: at.since, ...after('updated_at', at) }),
  deleted: (at: SyncPosition) => ({ sort: 'deleted_at', deleted_since: at.since, ...after('deleted_at', at) }),
}
