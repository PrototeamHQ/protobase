import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import pg from 'pg'
import type { ActionName, Recording } from '../recording'
import { lookUp, replay } from './replay'

// Supabase Auth's actions the tests take, done to the database as the recording shows Supabase Auth doing them: the
// recorded statements, as supabase_auth_admin, on the replay's values. What Supabase Auth decides in its own code, such
// as whether a password matches, decides between recorded actions; a case no recording covers fails.

/** A session the replica's password sign-in opened, which updating one's own user takes in place of a token. */
export type Session = { id: string; userId: string }

export const supabaseAuthReplica = (url: string, { actions, codeSignInNulls }: Pick<Recording, 'actions' | 'codeSignInNulls'>) => {
  const connected = async <T>(work: (client: pg.Client) => Promise<T>) => {
    const client = new pg.Client({ connectionString: url })
    await client.connect()
    try {
      return await work(client)
    } finally {
      await client.end()
    }
  }
  const statusOf = (name: ActionName) => actions[name][0].status
  const userFor = async (client: pg.Client, name: ActionName, found: { email?: string; userId?: string }) => {
    const user = await lookUp(client, actions[name], found)
    if (!user) throw new Error(`No recording of ${name} for a user Supabase Auth does not find`)
    return user
  }

  return {
    /** Signs up, confirmed at once, as Supabase Auth does with GOTRUE_MAILER_AUTOCONFIRM. */
    signUp: (email: string, password: string, data: Record<string, unknown>) =>
      connected(async (client) => {
        const userId = randomUUID()
        await replay(client, actions.signUp, { email, password, data, userId })
        return { status: statusOf('signUp'), user: { id: userId } }
      }),

    passwordSignIn: (email: string, password: string) =>
      connected(async (client) => {
        const user = await userFor(client, 'passwordSignIn', { email })
        if (!user.email_confirmed_at || user.banned_until > new Date()) throw new Error('No recording of a password sign-in by an unconfirmed or banned user')
        const context = { email, password, userId: user.id, before: user.raw_user_meta_data, sessionId: randomUUID() }
        if (!(await bcrypt.compare(password, user.encrypted_password ?? ''))) {
          await replay(client, actions.passwordSignInRefused, context)
          return { status: statusOf('passwordSignInRefused') }
        }
        await replay(client, actions.passwordSignIn, context)
        return { status: statusOf('passwordSignIn'), session: { id: context.sessionId, userId: user.id } as Session }
      }),

    /** Signs in by the one-time code Supabase Auth would email, which it refuses a user missing a column it reads. */
    codeSignIn: (email: string) =>
      connected(async (client) => {
        // The row by its address alone, since a NULL in a column Supabase Auth selects by, such as instance_id, hides
        // it from the recorded lookup that would otherwise answer the recorded refusal.
        const { rows } = await client.query('select * from users where email = $1', [email])
        if (!rows[0]) throw new Error('No recording of codeSignIn for an address auth.users does not hold')
        const refused = codeSignInNulls.find(({ column }) => rows[0][column] === null)
        if (refused) return { status: refused.status }
        const user = await userFor(client, 'codeSignIn', { email })
        await replay(client, actions.codeSignIn, { email, userId: user.id, before: user.raw_user_meta_data })
        return { status: statusOf('codeSignIn'), user: { id: user.id as string } }
      }),

    /** Changes the user's own metadata, as supabase.auth.updateUser does with their session. */
    updateOwnUser: (session: Session, data: Record<string, unknown>) =>
      connected(async (client) => {
        // Supabase Auth deletes a key sent as null, which no recorded update shows.
        if (Object.values(data).includes(null)) throw new Error('No recording of an update that deletes a metadata key')
        const user = await userFor(client, 'updateOwnUser', { userId: session.userId })
        await replay(client, actions.updateOwnUser, { email: user.email, userId: user.id, sessionId: session.id, data, before: user.raw_user_meta_data })
        return { status: statusOf('updateOwnUser') }
      }),

    ban: (id: string, duration: '24h' | 'none') =>
      connected(async (client) => {
        const name = `ban:${duration}` as const
        const user = await userFor(client, name, { userId: id })
        await replay(client, actions[name], { email: user.email, userId: user.id, before: user.raw_user_meta_data })
        return { status: statusOf(name) }
      }),
  }
}
