import { createWhere, printFilter, type ConversationPageModel, type NotificationSettingModel } from '@protobase/schema'
import { useOptionalAuth } from '../auth/auth-provider'
import { useAdminMeta } from '../app/meta-gate'
import { useList } from '../data/use-list'
import { valueBeforeSetting } from '../app/conversation-page/notification-setting'

const where = createWhere()

/** The filter of the reader's own settings of the records `keys`, by its author `author`. */
export const ownSettingsFilter = (setting: Pick<NotificationSettingModel, 'field'>, author: string, me: string, keys: readonly string[]) => printFilter(where.and(where.eq(author, me), where.in(setting.field, [...keys])))

/**
 * The keys of the records `keys` the reader muted, by their own setting rows: a record without one is muted when a
 * create mutes it, `mutedBefore`, as the header's bell shows it then.
 */
export const mutedKeys = (setting: Pick<NotificationSettingModel, 'field' | 'muted'>, rows: readonly Record<string, unknown>[], keys: readonly string[], mutedBefore = false) => {
  const muted = setting.muted
  if (muted === undefined) return new Set<string>()
  const chosen = new Map(rows.filter((row) => row[setting.field] != null).map((row) => [String(row[setting.field]), row[muted] === true]))
  return new Set(keys.filter((key) => chosen.get(key) ?? mutedBefore))
}

/**
 * The keys of the records `keys` the reader muted, by the conversation page's `notifications`: read in one request of
 * their own settings of those records, and again whenever the setting resource is, as after the header's bell changed
 * one. Empty without a `muted` field, for a visitor and while it reads.
 */
export const useMutedRecords = (page: ConversationPageModel | undefined, keys: readonly string[]) => {
  const auth = useOptionalAuth()
  const me = auth?.state.kind === 'signed-in' ? auth.state.user.id : undefined
  const { resources } = useAdminMeta()
  const setting = page?.notifications
  const model = setting && resources[setting.resource]
  const author = model?.author
  const enabled = setting?.muted !== undefined && author !== undefined && me !== undefined && keys.length > 0
  const list = useList(setting?.resource ?? '', {
    filter: enabled ? ownSettingsFilter(setting, author, me, keys) : undefined,
    fields: enabled ? [setting.field, setting.muted!] : undefined,
    pageSize: Math.max(keys.length, 1),
    enabled,
  })
  if (!enabled || list.data === undefined) return new Set<string>()
  return mutedKeys(setting, list.items, keys, valueBeforeSetting(model?.fields[setting.muted!]) === true)
}
