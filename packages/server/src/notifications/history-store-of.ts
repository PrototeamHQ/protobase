import type { AdminAuth } from '../better-auth/create-auth'
import type { HistoryStore } from './history-store'

export { historyStore } from './public'

/** Has `auth` remove a user's history from `store` when it deletes the user, before and once more after. */
export const removeHistoryWithUsers = (auth: AdminAuth, store: HistoryStore) => {
  auth.userDeletion.set('notifications-history', (userId) => store.removeAllForUser(userId))
}
