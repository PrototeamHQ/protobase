import { sql } from 'kysely'
import type { AuthContext } from './organizations/store'
import { storeSqlOf } from './store/store-sql'

/** What a device store query needs of Better Auth's context: its options and the store's names. */
export type DeviceStoreContext = Pick<AuthContext, 'options'>

/** A device account of the person, with the tokens of the sessions it began, as one row of `deviceLinkRows`. */
export type DeviceLinkRow = { id: string; providerId: string; idToken: string | null; createdAt: Date; sessions: string[] }

/**
 * The person's accounts of the device `providers`, oldest first, each with the tokens of every session it began: one
 * query, which the user's accounts' index, `device_session_account_id_idx` and the sessions' key serve. A device
 * session names its account as text, also in a store whose ids are uuids, so the account's id is compared as text.
 */
export const deviceLinkRows = async (context: DeviceStoreContext, userId: string, providers: string[]) => {
  const store = storeSqlOf(context)
  const account = store.table('account')
  const a = account.columns
  const device = store.table('device_session')
  const d = device.columns
  const session = store.table('session')
  const s = session.columns
  const { rows } = await sql<DeviceLinkRow>`select a.id, a.${a.provider_id} as "providerId", a.${a.id_token} as "idToken", a.${a.created_at} as "createdAt",
  coalesce(array_agg(s.${s.token} order by s.${s.created_at}) filter (where s.${s.token} is not null), '{}') as sessions
from ${account} a
left join ${device} d on d.${d.account_id} = a.id::text
left join ${session} s on s.id = d.${d.session_id}
where a.${a.user_id} = ${userId} and a.${a.provider_id} in (${sql.join(providers)})
group by a.id
order by a.${a.created_at}, a.id`.execute(store.db)
  return rows
}

/**
 * Ends every session the device account `accountId` began, however many, in one statement that
 * `device_session_account_id_idx` serves; their `device_session` rows go with them. Ending a session needs nothing
 * else: its cookie and tokens are refused once its row is gone.
 */
export const endDeviceSessions = async (context: DeviceStoreContext, accountId: string) => {
  const store = storeSqlOf(context)
  const device = store.table('device_session')
  const { session_id, account_id } = device.columns
  await sql`delete from ${store.table('session')} s using ${device} d where d.${session_id} = s.id and d.${account_id} = ${accountId}`.execute(store.db)
}

export type DeviceIdentity = { provider: string; subject: string; sid: string }
type DeviceSession = { id: string; userId: string; accountId: string; activeRole: string | null; organizationId: string | null }

/** The latest live session this account began under the signed provider session, never another device of the same user. */
export const liveDeviceSession = async (context: DeviceStoreContext, { provider, subject, sid }: DeviceIdentity, organizations: boolean) => {
  const store = storeSqlOf(context)
  const account = store.table('account')
  const a = account.columns
  const device = store.table('device_session')
  const d = device.columns
  const session = store.table('session')
  const s = session.columns
  const refused = store.table('refused_account')
  const r = refused.columns
  const { rows } = await sql<DeviceSession>`select s.id, s.${s.user_id} as "userId", d.${d.account_id} as "accountId",
  s.${s.active_role} as "activeRole", ${organizations ? sql`s.${s.active_organization_id}` : sql`null`} as "organizationId"
from ${account} a
join ${device} d on d.${d.account_id} = a.id::text
join ${session} s on s.id = d.${d.session_id} and s.${s.user_id} = a.${a.user_id}
where a.${a.provider_id} = ${provider} and a.${a.account_id} = ${subject}
  and s.${s.sign_in_provider} = ${provider} and s.${s.sign_in_sid} = ${sid}
  and s.${s.impersonated_by} is null and s.${s.expires_at} > clock_timestamp()
  and not exists (select from ${refused} where ${r.provider_id} = ${provider} and ${r.account_id} = ${subject})
order by s.${s.created_at} desc, s.id desc limit 1`.execute(store.db)
  return rows[0]
}

/** The same deadline and refresh threshold as a session request. A concurrent sign-out or refresh leaves nothing to do. */
export const extendDeviceSession = async (context: Pick<AuthContext, 'options' | 'sessionConfig'>, matched: DeviceSession) => {
  const store = storeSqlOf(context)
  const session = store.table('session')
  const s = session.columns
  const device = store.table('device_session')
  const d = device.columns
  const { expiresIn, updateAge } = context.sessionConfig
  await sql`update ${session} s set ${s.expires_at} = statement_timestamp() + ${expiresIn} * interval '1 second', ${s.updated_at} = statement_timestamp()
from ${device} d
where s.id = ${matched.id} and s.${s.user_id} = ${matched.userId} and s.id = d.${d.session_id} and d.${d.account_id} = ${matched.accountId}
  and s.${s.expires_at} > clock_timestamp()
  and s.${s.expires_at} <= statement_timestamp() + ${expiresIn - updateAge} * interval '1 second'`.execute(store.db)
}
