import { APIError } from 'better-auth/api'
import { sql } from 'kysely'
import * as z from 'zod'
import type { AuthContext } from '../organizations/store'
import { deviceAccessRevision, deviceSecurity } from '../revocations/revocation-reads'
import { storeSqlOf } from '../store/store-sql'

/** Only the existing signed-in two-factor verifier can mark this one challenge answered. It cannot activate it. */
export const confirmDevice = async (context: AuthContext, userId: string, challenge: string) => {
  const invalid = () => new APIError('FORBIDDEN', { code: 'DEVICE_CHALLENGE_ENDED', message: 'This device is no longer waiting for confirmation.' })
  if (!z.uuid().safeParse(challenge).success) throw invalid()
  const store = storeSqlOf(context)
  const device = store.table('mcp_device')
  const d = device.columns
  const link = store.table('account')
  const a = link.columns
  const { rows } = await sql`update ${device} d set ${d.confirmed_at} = clock_timestamp() from ${link} a
    where d.${d.challenge} = ${challenge} and d.${d.confirmed_at} is null and d.${d.expires_at} > clock_timestamp()
      and d.${d.user_id} = ${userId} and a.id = d.${d.account_id} and a.${a.user_id} = d.${d.user_id}
      and d.${d.access}->>'revision' is not distinct from ${deviceAccessRevision(store, userId)}
      and d.${d.security} = ${deviceSecurity(store, userId)} and d.${d.challenge_expires_at} > clock_timestamp()
    returning d.id`.execute(store.db)
  if (!rows.length) throw invalid()
}

/** One read for all of the person's device labels and outstanding challenges on the Devices page. */
export const deviceDetails = async (context: AuthContext, userId: string) => {
  const store = storeSqlOf(context)
  const device = store.table('mcp_device')
  const d = device.columns
  const link = store.table('account')
  const { rows } = await sql<{ id: string; device: string | null; challenge: string | null }>`
    select a.id, d.${d.device_name} as device, case when d.${d.confirmed_at} is null and d.${d.expires_at} > clock_timestamp()
      and d.${d.access}->>'revision' is not distinct from ${deviceAccessRevision(store, userId)}
      and d.${d.security} = ${deviceSecurity(store, userId)} and d.${d.challenge_expires_at} > clock_timestamp() then d.${d.challenge} end as challenge
    from ${device} d join ${link} a on a.id = d.${d.account_id} where d.${d.user_id} = ${userId}`.execute(store.db)
  return new Map(rows.map((row) => [row.id, row]))
}
