import { randomUUID } from 'node:crypto'
import { sql, type Transaction } from 'kysely'
import type { AuthContext } from '../organizations/store'
import type { DeviceStoreContext } from '../platform-device-store'
import { storeSqlOf, type StoreSql } from '../store/store-sql'
import type { DeviceProof } from './device-demand'

/** How long a link to authorize a device works, and what its page keeps of it. */
export const linkSeconds = 600

/** What the person authorized: the role and organization the device works with, and what they proved it was them with. */
export type DeviceGrant = {
  role: string
  organizationId?: string
  /** The person's membership it was given in, by its row's id: the grant ends with it, also when they are added again. */
  membership?: string
  proof: DeviceProof
  /** The passkey or authenticator app of the proof, by its row's id: the grant ends with it. */
  factor?: string
}

/**
 * What the app keeps of a device, one row in Better Auth's verification table, which every store has. Everything that
 * uses or ends its links or its authorization gives it a new `generation`, so a link of an earlier one is of no use.
 */
export type DeviceRecord = { generation: string; grant?: DeviceGrant }

const prefix = 'protobase-device-'
const identifierOf = (accountId: string) => `${prefix}${accountId}`

/** The generation of a device nothing is kept of. */
export const noGeneration = ''

const lock = (identifier: string) => sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${identifier}, 0))`

const readRecord = async (db: StoreSql['db'] | Transaction<any>, store: StoreSql, identifier: string): Promise<DeviceRecord> => {
  const verification = store.table('verification')
  const v = verification.columns
  const { rows } = await sql<{ value: string }>`select ${v.value} as value from ${verification} where ${v.identifier} = ${identifier} and ${v.expires_at} > ${new Date()}`.execute(db)
  return rows[0] ? (JSON.parse(rows[0].value) as DeviceRecord) : { generation: noGeneration }
}

const writeRecord = async (trx: Transaction<any>, store: StoreSql, identifier: string, record: DeviceRecord, expiresAt: Date) => {
  const verification = store.table('verification')
  const v = verification.columns
  const now = new Date()
  await sql`delete from ${verification} where ${v.identifier} = ${identifier}`.execute(trx)
  await sql`insert into ${verification} (id, ${v.identifier}, ${v.value}, ${v.expires_at}, ${v.created_at}, ${v.updated_at}) values (${store.newId}, ${identifier}, ${JSON.stringify(record)}, ${expiresAt}, ${now}, ${now})`.execute(trx)
}

/** What the app keeps of the device with the account `accountId`. */
export const deviceRecord = (context: DeviceStoreContext, accountId: string) => {
  const store = storeSqlOf(context)
  return readRecord(store.db, store, identifierOf(accountId))
}

/**
 * Moves the device on from `generation`, with `grant` for `seconds` or without one, and answers its new generation;
 * `undefined`, changing nothing, when it moved on already. Of two links used at once, one wins.
 */
export const moveDevice = (context: DeviceStoreContext, accountId: string, generation: string, seconds: number, grant?: DeviceGrant) => {
  const store = storeSqlOf(context)
  const identifier = identifierOf(accountId)
  return store.db.transaction().execute(async (trx) => {
    await lock(identifier).execute(trx)
    if ((await readRecord(trx, store, identifier)).generation !== generation) return
    const next = randomUUID()
    await writeRecord(trx, store, identifier, { generation: next, ...(grant && { grant }) }, new Date(Date.now() + seconds * 1000))
    return next
  })
}

/**
 * Keeps the `generation` of a device without an authorization for as long as a link made now works, so the link does not
 * end before its time.
 */
export const keepGeneration = async (context: DeviceStoreContext, accountId: string, generation: string) => {
  if (generation === noGeneration) return
  const store = storeSqlOf(context)
  const identifier = identifierOf(accountId)
  await store.db.transaction().execute(async (trx) => {
    await lock(identifier).execute(trx)
    const record = await readRecord(trx, store, identifier)
    if (record.generation === generation && !record.grant) await writeRecord(trx, store, identifier, record, new Date(Date.now() + linkSeconds * 1000))
  })
}

/** Forgets a device that was signed out: its account goes too, so no link of it opens again. */
export const endDeviceRecord = ({ internalAdapter }: { internalAdapter: Pick<AuthContext['internalAdapter'], 'deleteVerificationByIdentifier'> }, accountId: string) =>
  internalAdapter.deleteVerificationByIdentifier(identifierOf(accountId))

/** Ends the authorization and the open links of every device the person has at `providers`. */
export const endDeviceAuthorizations = async (context: DeviceStoreContext, userId: string, providers: string[]) => {
  if (providers.length === 0) return
  const store = storeSqlOf(context)
  const account = store.table('account')
  const a = account.columns
  await store.db.transaction().execute(async (trx) => {
    // In one order, so two of these for one person never wait for each other.
    const { rows } = await sql<{ id: string }>`select id::text as id from ${account} where ${a.user_id} = ${userId} and ${a.provider_id} in (${sql.join(providers)}) order by id`.execute(trx)
    for (const { id } of rows) {
      await lock(identifierOf(id)).execute(trx)
      await writeRecord(trx, store, identifierOf(id), { generation: randomUUID() }, new Date(Date.now() + linkSeconds * 1000))
    }
  })
}
