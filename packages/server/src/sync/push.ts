import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncRow } from '@protobase/schema'
import { claim, dueRecords, nextDue, type Claimed, type Due } from './claim'
import { confirm } from './confirm'
import { isHeld, logHeld } from './holding'
import { idText, valueAt } from './map-row'
import { OwnCodeError, runOwn } from './own-code'
import { takeBackStuck } from './pending'
import { peopleOf, type People } from './people'
import { onTheWay, putBack, setAside, tryAgain } from './put-back'
import { rowsIn, takingOf, type Reading } from './reads'
import { sourceValues } from './relations'
import { merged, sourceBody } from './source-body'
import { SourceError } from './source-error'
import { stampOf } from './stamp'
import { databaseNow, lockSynced, type Synced } from './synced'
import { takeChanged } from './take-rows'

/** How long one job sends on, which a worker that shuts down waits for. */
const pushForMs = 20_000

// Settles changes in one transaction, which tells whoever made those that wait for a person from now on.
const settling = <T>({ db, tellAuthors }: Reading, synced: Synced, work: (trx: Db) => Promise<T>) =>
  db.transaction().execute(async (trx) => {
    await lockSynced(trx, synced)
    const settled = await work(trx)
    await tellAuthors(trx, synced)
    return settled
  })

// Asks the source first who our users are there, and what others changed of the records to send, so that it is a conflict
// here rather than lost there.
const prepare = async (reading: Reading, synced: Synced, due: readonly Due[]): Promise<People> => {
  const { db, client, signal } = reading
  const { sync } = synced
  const keys = due.flatMap((one) => one.remote_key ?? [])
  const requestedAt = await databaseNow(db)
  const ask = async () => {
    const people = await peopleOf(reading, sync.source, { userIds: due.map((one) => one.actor) })
    const rows: SyncRow[] = sync.byKeys && keys.length > 0 ? rowsIn(synced, (await client.read(sync.path, sync.byKeys(keys), signal)).body) : []
    return { people, rows, taking: await takingOf(reading, synced, rows) }
  }
  const { people, rows, taking } = await ask().catch(async (error: unknown) => {
    // Counted as a try of each, or a source that never answers this would hold them for good without a word.
    if (error instanceof SourceError && error.kind !== 'wait') await settling(reading, synced, (trx) => tryAgain(trx, synced, sql`p."state" = 'waiting' and p."key" = any(${due.map((one) => one.key)})`, error.message, { counts: 1 }))
    throw error
  })
  if (rows.length === 0) return people
  await settling(reading, synced, (trx) => takeChanged(trx, synced, taking, rows, requestedAt))
  return people
}

// The source's id of a record it was asked to make.
const createdId = ({ sync }: Synced, body: unknown) => {
  const at = sync.push!.create!.key
  const id = idText(valueAt(body, at))
  if (id === undefined) throw new SourceError('refused', `The answer to a new record has no id at "${at}"`)
  return id
}

// Sends one record's changes; what its relations point to and the source has not got yet waits for that.
const sendOne = async (reading: Reading, synced: Synced, { key }: Due, claimed: Claimed, { personOf }: People) => {
  const { db, registry, changes, client, signal, origin } = reading
  const { update, create } = synced.sync.push!
  const { known: sent, unknown } = await sourceValues(db, synced, registry, claimed.changes)
  if (unknown.length > 0) await settling(reading, synced, (trx) => tryAgain(trx, synced, onTheWay(key, unknown), 'The record it points to is not there yet', { apart: true, spentAs: 'invalid' }))
  if (Object.keys(sent).length === 0) return
  const user = claimed.actor === null ? undefined : personOf.get(claimed.actor)
  const by = user && { user }
  const send = async () => {
    const last = Object.keys(claimed.changes).filter((name) => Object.hasOwn(sent, name)).at(-1)!
    const body = merged(sourceBody(synced, sent), stampOf(synced, origin, key, claimed.transactions[last]!))
    if ('remote_key' in claimed) return void (await client.send(runOwn(() => update({ key: claimed.remote_key, body, ...by })), signal, user))
    return createdId(synced, (await client.send(runOwn(() => create!.request({ id: claimed.createAs, body, ...by })), signal, user)).body)
  }
  const settle = async () => {
    const created = await send()
    const kept = await db.transaction().execute(async (trx) => {
      await lockSynced(trx, synced)
      return confirm(trx, synced, changes, { key, fields: Object.keys(sent), ...(created !== undefined && { created }) })
    })
    if (!kept) throw new SourceError('refused', 'It has this record already, and that one is here too')
  }
  const notTaken = async (error: unknown) => {
    if (!(error instanceof SourceError)) throw error
    await settling(reading, synced, (trx) => putBack(trx, synced, key, sent, error))
    // Not about this change, so nothing else is sent now either.
    if (error.kind !== 'refused') throw error
  }
  await settle().catch(notTaken).catch(async (error: unknown) => {
    if (error instanceof OwnCodeError) await settling(reading, synced, (trx) => setAside(trx, synced, key, sent, error))
    throw error
  })
}

/**
 * Sends the waiting changes of a resource, a request for each record. None goes while the resource's changes are held.
 * Gives when to go on, where more are due or this job was long enough.
 */
export const pushWaiting = async (reading: Reading, synced: Synced): Promise<Date | undefined> => {
  const { db, client, signal } = reading
  const until = Date.now() + pushForMs
  const goesOn = () => !signal.aborted && Date.now() < until
  await takeBackStuck(db, synced, client.timeoutMs)
  while (goesOn()) {
    if (await isHeld(db, synced)) return void (await logHeld(db, synced))
    const asked = await dueRecords(db, synced)
    if (asked.length === 0) return nextDue(db, synced)
    const people = await prepare(reading, synced, asked)
    // What was read may have settled some of them. Of a record whose oldest is somebody else's now, it is not known who that is there.
    const due = (await dueRecords(db, synced)).filter((one) => asked.some(({ key, actor }) => key === one.key && actor === one.actor))
    for (const one of due) {
      if (!goesOn()) break
      const claimed = await claim(db, synced, one)
      if (claimed) await sendOne(reading, synced, one, claimed, people)
    }
  }
  return new Date()
}
