import type { Client, RecordSync } from '@protobase/client'

type Choice = Parameters<Client['settle']>[2]

/** A fake API whose one synced record has changes its source does not have yet (`start`), which settling changes as the server does; `choices` are the ones made. */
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
  return { choices, client: { ...client, recordSync: async () => sync, settle } }
}
