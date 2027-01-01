import { createHash } from 'node:crypto'
import type { Db } from '@protobase/query'
import { appPath, type SyncSource } from '@protobase/schema'
import type { Locale, SyncStopCause } from '@protobase/schema/internal'
import { messages } from '../locale/messages'
import { maxRecipients, type SendNotification } from '../notifications/send-input'
import { syncIssuesName } from './issues-resource'

const text = messages('sync')

/** Why a source stopped, and whether any of its resources `sends` changes, which wait then. */
type Stopped = { cause: SyncStopCause; sends: boolean }

/** Tells people that a source stopped. */
export type TellStopped = (db: Db, source: SyncSource, stopped: Stopped) => Promise<void>

type Telling = {
  /** Undefined in an app without notifications, which tells nobody: it is in the admins' list either way. */
  send?: SendNotification
  /** The ids of the app's admins, where its sign-in knows them. */
  admins?: () => Promise<readonly string[]>
  /** Where the app is served, for a link to the list. */
  origin?: string
  locale?: Locale
}

/** Tells the users the source names, or the app's admins: each once, and all of them or none. */
export const tellStopped = ({ send, admins, origin, locale = 'en' }: Telling): TellStopped => async (db, { name, label, tell = admins }, { cause, sends }) => {
  const userIds = send && tell ? [...new Set(await tell())] : []
  if (userIds.length === 0) return
  const words = { source: label, cause, sends: sends ? 'yes' : 'no' }
  const [title, body] = cause === 'fewer' ? (['fewer', 'fewerBody'] as const) : (['stopped', 'stoppedBody'] as const)
  const message = {
    title: text(locale)(title, words),
    body: text(locale)(body, words),
    // One per source, so a later one replaces it on a phone.
    tag: createHash('sha256').update(`sync:${name}`).digest('hex').slice(0, 32),
    ...(origin !== undefined && { url: `${origin}${appPath({ kind: 'list', resource: syncIssuesName })}` }),
  }
  await db.transaction().execute(async (trx) => {
    for (let at = 0; at < userIds.length; at += maxRecipients) await send!(trx, { userIds: userIds.slice(at, at + maxRecipients), inbox: true }, message)
  })
}
