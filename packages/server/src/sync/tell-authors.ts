import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { appPath, type ViewModel } from '@protobase/schema'
import { asSentence, humanize, type Locale, type SyncRefused } from '@protobase/schema/internal'
import { anonymousUserId } from '../anonymous'
import { messages } from '../locale/messages'
import { historyLimits } from '../notifications/history-limits'
import type { SendNotification } from '../notifications/send-input'
import { plainWords } from './plain-words'
import type { Synced } from './synced'

const text = messages('sync')

/** Tells whoever made them of the changes of a resource that came to wait for a person in this transaction. */
export type TellAuthors = (trx: Db, synced: Synced) => Promise<void>

type Telling = {
  /** Undefined in an app without notifications, which tells nobody: it is on the record and in the admins' list either way. */
  send?: SendNotification
  /** Where the fields' labels are. */
  views: readonly ViewModel[]
  /** Where the app is served, for a link to the record. */
  origin?: string
  locale?: Locale
}

type Opened = { key: string; actor: string; fields: string[]; kinds: ('conflict' | SyncRefused)[]; reasons: string[] | null }

// What opened in this transaction has its time.
const openedNow = async (trx: Db, { name }: Synced) =>
  (await sql<Opened>`select "key", "actor", array_agg("field" order by "field") as fields, array_agg(distinct coalesce("refusal", 'conflict')) as kinds,
      array_agg(distinct "error") filter (where "refusal" in ('invalid', 'forbidden') and "error" <> '') as reasons
    from "sync"."pending" where "resource" = ${name} and "state" in ('conflict', 'failed') and "opened_at" = now() and "actor" is not null and "actor" <> ${anonymousUserId} group by 1, 2 order by 1, 2`.execute(trx)).rows

/** One notification per person and record, however many of its fields it is about. */
export const tellAuthors = ({ send, views, origin, locale = 'en' }: Telling): TellAuthors => async (trx, synced) => {
  if (!send) return
  const { name, sync } = synced
  const labels = views.find((view) => view.resource === name)?.fields
  const list = new Intl.ListFormat(locale)
  for (const { key, actor, fields, kinds, reasons } of await openedNow(trx, synced)) {
    const words = {
      kind: kinds.length === 1 ? kinds[0]! : 'several',
      source: sync.source.label,
      count: fields.length,
      fields: list.format(fields.map((field) => labels?.[field]?.label ?? humanize(field))),
      reasons: (reasons ?? []).map(asSentence).join(' '),
    }
    const url = origin === undefined ? undefined : `${origin}${appPath({ kind: 'record', resource: name, key })}`
    await send(trx, { userIds: [actor], inbox: true }, {
      // One that is too long would undo what it tells of. All of it is on the record. A link too long is left out.
      title: plainWords(text(locale)('unsent', words), historyLimits.title),
      body: plainWords(text(locale)('unsentBody', words), historyLimits.body),
      // One per record, so a later one replaces it on a phone.
      tag: createHash('sha256').update(JSON.stringify(['sync', name, key])).digest('hex').slice(0, 32),
      ...(url !== undefined && url.length <= historyLimits.url && { url }),
    })
  }
}
