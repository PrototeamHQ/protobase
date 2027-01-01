import type { Client, RecordSync, SyncItem } from '@protobase/client'

type Choice = Parameters<Client['settle']>[2]

/** A fake API whose one synced record has changes its source does not have yet (`start`), which saving and settling change as the server does; `choices` are the ones made. */
export const fakeSync = (client: Client, start: RecordSync) => {
  let sync = start
  const choices: Choice[] = []
  const settle: Client['settle'] = async (resource, key, choice) => {
    choices.push(choice)
    const { keep = {}, ignore = [] } = choice
    const theirs = sync.items.filter((item) => keep[item.field] === 'theirs')
    if (theirs.length > 0) await client.update(resource, key, Object.fromEntries(theirs.map((item) => [item.field, item.source_value])), (await client.get(resource, key)).etag)
    const items = sync.items.filter((item) => !theirs.includes(item)).map((item) => (keep[item.field] === 'ours' ? { ...item, state: 'waiting' as const, refusal: null, reason: null } : { ...item, ignored: item.ignored || ignore.includes(item.field) }))
    sync = { ...sync, items }
    return sync
  }
  // A refused value saved anew waits to be sent, or is a conflict when the source changed the field since.
  const saved = (item: SyncItem, value: unknown): SyncItem => ({
    ...item, new_value: value, ignored: false, changed_at: new Date().toISOString(), ...(item.state === 'failed' && { state: item.source_at === null ? 'waiting' : 'conflict', refusal: null, reason: null }),
  })
  const update: Client['update'] = async (resource, key, patch, etag) => {
    const record = await client.update(resource, key, patch, etag)
    const known = sync.items.map((item) => (Object.hasOwn(patch, item.field) ? saved(item, (patch as Record<string, unknown>)[item.field]) : item))
    const fresh = Object.entries(patch).filter(([field]) => !known.some((item) => item.field === field)).map(([field, value]): SyncItem => ({
      field, state: 'waiting', refusal: null, reason: null, ignored: false, old_value: null, new_value: value, source_value: null, changed_by: null, changed_at: new Date().toISOString(), source_by: null, source_at: null,
    }))
    sync = { ...sync, items: [...known, ...fresh] }
    return record
  }
  return { choices, client: { ...client, recordSync: async () => sync, settle, update } }
}
