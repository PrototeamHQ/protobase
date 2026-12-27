import { APIError } from 'better-auth/api'
import { sql } from 'kysely'
import type { AuthContext } from '../organizations/store'
import { storeSqlOf } from '../store/store-sql'

/** An origin a session of the provider got ID tokens for, with the subject they named. */
type SessionAudience = { audience: string; subject: string }

const ended = () => new APIError('BAD_REQUEST', { error: 'invalid_grant', error_description: 'subject_token has no live session' })

/**
 * Lock the session through registration, even for a repeat exchange that inserts nothing. If a delete
 * wins the lock there is no session to return, and the caller must issue no proof. Otherwise the delete
 * waits until its trigger can see this origin.
 */
export const recordAudience = async (context: Pick<AuthContext, 'options'>, sessionId: string | null | undefined, { audience, subject }: SessionAudience) => {
  if (!sessionId) throw ended()
  const store = storeSqlOf(context)
  const session = store.table('session')
  const table = store.table('session_audience')
  const a = table.columns
  const now = new Date()
  const { rows } = await sql`with live as (
  select id from ${session} where id = ${sessionId} and ${session.columns.expires_at} > ${now} for key share
), recorded as (
  insert into ${table} (${a.session_id}, ${a.audience}, ${a.subject}, ${a.created_at})
  select id, ${audience}, ${subject}, ${now} from live
  on conflict (${a.session_id}, ${a.audience}) do nothing
)
select id from live`.execute(store.db)
  if (rows.length === 0) throw ended()
}
