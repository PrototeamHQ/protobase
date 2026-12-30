import type { Db } from '@protobase/query'
import { checkAppId } from './apns/apns-settings'
import type { DeviceStore } from './device-store'
import type { HistoryStore } from './history-store'
import { historyNames, notificationsNames, type NotificationsOptions } from './options'
import type { PushSender } from './sender'

// Validate table names at configuration time. Load the SQL implementation on first use.
export const postgresDeviceStore = (db: Db, options: NotificationsOptions = {}): DeviceStore => {
  const names = notificationsNames(options)
  let store: Promise<DeviceStore> | undefined
  const get = () => store ??= import('./postgres-store').then((module) => module.deviceStoreFor(db, names))
  return {
    register: async (...args) => (await get()).register(...args),
    remove: async (...args) => (await get()).remove(...args),
    listForUser: async (...args) => (await get()).listForUser(...args),
    listByIds: async (...args) => (await get()).listByIds(...args),
    removeGone: async (...args) => (await get()).removeGone(...args),
    removeAllForUser: async (...args) => (await get()).removeAllForUser(...args),
  }
}

export const postgresHistoryStore = (db: Db, options: NotificationsOptions = {}): HistoryStore => {
  const names = historyNames(options)
  let store: Promise<HistoryStore> | undefined
  const get = () => store ??= import('./postgres-history-store').then((module) => module.historyStoreFor(db, names))
  return {
    record: async (...args) => (await get()).record(...args),
    list: async (...args) => (await get()).list(...args),
    countUnread: async (...args) => (await get()).countUnread(...args),
    markRead: async (...args) => (await get()).markRead(...args),
    markAllRead: async (...args) => (await get()).markAllRead(...args),
    removeAllForUser: async (...args) => (await get()).removeAllForUser(...args),
  }
}

/**
 * The devices' store `notifications` configures: the app's own `store`, or the devices table in `db`. An app that
 * deletes users without Protobase's auth calls its `removeAllForUser` as it deletes one.
 */
export const deviceStore = (db: Db, options: NotificationsOptions = {}) => options.store ?? postgresDeviceStore(db, options)

/**
 * The history's store `notifications` configures: the app's own `historyStore`, or the history table in `db`. An app
 * that deletes users without Protobase's auth calls its `removeAllForUser` as it deletes one.
 */
export const historyStore = (db: Db, options: NotificationsOptions = {}) => options.historyStore ?? postgresHistoryStore(db, options)

// Sender metadata is read at startup. Share one sender, including its token cache, across sends.
const lazySend = (load: () => Promise<PushSender>): PushSender['send'] => {
  let sender: Promise<PushSender> | undefined
  return async (...args) => (await (sender ??= load())).send(...args)
}

export const webPushSender: typeof import('./web-push/web-push-sender').webPushSender = (settings, options) => ({
  kinds: ['web'],
  publicKey: settings.publicKey,
  send: lazySend(async () => (await import('./web-push/web-push-sender')).webPushSender(settings, options)),
})

export const fcmSender: typeof import('./fcm/fcm-sender').fcmSender = (...args) => ({
  kinds: ['fcm'],
  send: lazySend(async () => (await import('./fcm/fcm-sender')).fcmSender(...args)),
})

export const relaySender: typeof import('./relay/relay-sender').relaySender = (...args) => ({
  kinds: ['relay'],
  send: lazySend(async () => (await import('./relay/relay-sender')).relaySender(...args)),
})

export const apnsSender: typeof import('./apns/apns-sender').apnsSender = (settings, options) => {
  checkAppId(options.appId)
  return {
    kinds: ['apns'],
    send: lazySend(async () => (await import('./apns/apns-sender')).apnsSender(settings, options)),
  }
}
