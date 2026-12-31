import type { AdminAuth } from '../better-auth/create-auth'
import type { AuthContext } from '../better-auth/organizations/store'
import type { MatchUsers } from './people'

/** The app's users by their address, in one read, once it is confirmed: anyone can sign up with an address that is not theirs. */
export const usersByEmail = (auth: AdminAuth): MatchUsers => async (emails) => {
  const { adapter } = (await auth.$context) as unknown as AuthContext
  const users = await adapter.findMany<{ id: string; email: string }>({ model: 'user', where: [{ field: 'email', operator: 'in', value: [...emails] }, { field: 'emailVerified', value: true }], select: ['id', 'email'], limit: emails.length })
  return Object.fromEntries(users.map(({ id, email }) => [email.toLowerCase(), id]))
}
