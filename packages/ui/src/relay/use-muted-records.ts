import { createWhere, printFilter, type ConversationPageModel, type NotificationSettingModel } from '@protobase/schema'
import { useOptionalAuth } from '../auth/auth-provider'
import { useAdminMeta } from '../app/meta-gate'
import { useList } from '../data/use-list'

const where = createWhere()

/** The filter of the reader's own settings of the records `keys`, by its author `author`. */
export const ownSettingsFilter = (setting: Pick<NotificationSettingModel, 'field'>, author: string, me: string, keys: readonly string[]) => printFilter(where.and(where.eq(author, me), where.in(setting.field, [...keys])))

/** The keys of the records the reader muted, from their own setting rows. */
export const mutedKeys = (setting: Pick<NotificationSettingModel, 'field' | 'muted'>, rows: readonly Record<string, unknown>[]) => {
  const muted = setting.muted
  if (muted === undefined) return new Set<string>()
  return new Set(rows.filter((row) => row[muted] === true && row[setting.field] != null).map((row) => String(row[setting.field])))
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
  const author = setting && resources[setting.resource]?.author
  const enabled = setting?.muted !== undefined && author !== undefined && me !== undefined && keys.length > 0
  const list = useList(setting?.resource ?? '', {
    filter: enabled ? ownSettingsFilter(setting, author, me, keys) : undefined,
    fields: enabled ? [setting.field, setting.muted!] : undefined,
    pageSize: Math.max(keys.length, 1),
    enabled,
  })
  return enabled ? mutedKeys(setting, list.items) : new Set<string>()
}
