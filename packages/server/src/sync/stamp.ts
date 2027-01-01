import { appPath, type SyncRow } from '@protobase/schema'
import { runOwn } from './own-code'
import type { Synced } from './synced'

const leaves = (value: unknown, at: readonly string[] = []): string[] =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.entries(value).flatMap(([name, inner]) => leaves(inner, [...at, name])) : [at.join('.')]

/** Fails at startup when the source's stamp has no address to link to, or writes a field the map reads, whose value would come back as news. */
export const checkStamp = ({ name, sync: { source, map } }: Synced, origin: string | undefined) => {
  if (!source.stamp) return
  if (origin === undefined) throw new Error(`Sync source "${source.name}": its stamp links to this app, which needs its address: set PROTOBASE_URL, or url in protobase.config.ts`)
  const stamped = leaves(source.stamp({ url: origin }))
  for (const [field, rule] of Object.entries(map)) {
    const from = typeof rule === 'object' ? rule.from : rule
    if (typeof from === 'string' && stamped.some((path) => path === from || path.startsWith(`${from}.`) || from.startsWith(`${path}.`))) throw new Error(`Resource "${name}": "${field}" is read from "${from}", which the stamp of "${source.name}" writes`)
  }
}

/** What a change sent adds to the source's record: a link to the change here, by the transaction that made it. */
export const stampOf = ({ name, sync: { source } }: Synced, origin: string | undefined, key: string, transaction: string): SyncRow =>
  runOwn(() => source.stamp?.({ url: `${origin}${appPath({ kind: 'record', resource: name, key, change: transaction })}` })) ?? {}
