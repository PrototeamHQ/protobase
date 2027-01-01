import type { AdminAuth } from '../better-auth/create-auth'
import type { AuthContext } from '../better-auth/organizations/store'
import { activeAdminIds } from '../better-auth/store/active-admin'
import { storeSqlOf } from '../better-auth/store/store-sql'
import { maxRecipients } from '../notifications/send-input'

/** The ids of the app's admins who may sign in, at most as many as one notification reaches. */
export const adminIds = (auth: AdminAuth) => async (): Promise<readonly string[]> =>
  activeAdminIds(storeSqlOf((await auth.$context) as unknown as AuthContext), maxRecipients)
