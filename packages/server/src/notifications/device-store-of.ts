import type { AdminAuth } from '../better-auth/create-auth'
import type { DeviceStore } from './device-store'

export { deviceStore } from './public'

/** Has `auth` remove a user's devices from `store` when it deletes the user, before and once more after. */
export const removeDevicesWithUsers = (auth: AdminAuth, store: DeviceStore) => {
  auth.userDeletion.set('notifications', (userId) => store.removeAllForUser(userId))
}
