import { sql } from 'kysely'
import type { AuthContext } from '../organizations/store'
import { storeSqlOf } from '../store/store-sql'

type Context = Pick<AuthContext, 'options'>

/** An origin a session of the provider got ID tokens for, with the subject they named. */
export type SessionAudience = { audience: string; subject: string }

/**
 * Notes that the provider's session `sessionId` got an ID token for the origin `audience` naming `subject`: once per
 * session and origin, so a session that exchanges again writes nothing new.
 */
export const recordAudience = async (context: Context, sessionId: string, { audience, subject }: SessionAudience) => {
  const store = storeSqlOf(context)
  const table = store.table('session_audience')
  const a = table.columns
  await sql`insert into ${table} (${a.session_id}, ${a.audience}, ${a.subject}, ${a.created_at})
values (${sessionId}, ${audience}, ${subject}, ${new Date()})
on conflict (${a.session_id}, ${a.audience}) do nothing`.execute(store.db)
}

/** The origins the provider's session `sessionId` got ID tokens for, in one read its index serves. */
export const audiencesOf = async (context: Context, sessionId: string) => {
  const store = storeSqlOf(context)
  const table = store.table('session_audience')
  const a = table.columns
  const { rows } = await sql<SessionAudience>`select ${a.audience} as audience, ${a.subject} as subject from ${table} where ${a.session_id} = ${sessionId} order by ${a.audience}`.execute(store.db)
  return rows
}
