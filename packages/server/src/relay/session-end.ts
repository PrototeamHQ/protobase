import { sql } from 'kysely'
import type { AdminAuth } from '../better-auth/create-auth'
import { notBanned } from '../better-auth/organizations/app-people'
import type { AuthContext } from '../better-auth/organizations/store'
import { storeSqlOf } from '../better-auth/store/store-sql'

/** When the sign-in session with this id expires, or `undefined` when it is gone; read by its id, never its token. */
export const sessionEnd = (auth: AdminAuth, forTicket = false) => async (id: string) => {
  const store = storeSqlOf((await auth.$context) as unknown as AuthContext)
  const session = store.table('session')
  // Admission after an access change is decided in the store even if the bearer token's revocation cache still has
  // the old result. A banned account keeps its sign-in row but cannot fetch another people relay ticket.
  const users = store.table('user')
  const query = forTicket && auth.appPeople
    ? sql<{ expires: Date }>`select s.${session.columns.expires_at} as expires from ${session} s
      join ${users} u on u.id = s.${session.columns.user_id}
      where s.id = ${id} and ${notBanned(sql`u.${users.columns.banned}`, sql`u.${users.columns.ban_expires}`)}`
    : sql<{ expires: Date }>`select ${session.columns.expires_at} as expires from ${session} where id = ${id}`
  const { rows } = await query.execute(store.db)
  const expires = rows[0]?.expires
  return expires === undefined ? undefined : new Date(expires)
}

/** `sessionEnd` of the app's own sign-in, or none ever for an app without one, which has no sessions, only visitors. */
export const appSessionEnd = (auth: AdminAuth | undefined, forTicket = false) => (auth ? sessionEnd(auth, forTicket) : async (_id: string): Promise<Date | undefined> => undefined)

/** The sign-in sessions table, as SQL names it. */
export const sessionsTable = (auth: AdminAuth) => String(auth.names.table('session'))
