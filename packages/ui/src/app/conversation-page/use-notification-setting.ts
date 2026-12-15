import { useState } from 'react'
import { enumLabel, type NotificationSettingModel, type ResourceModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { useClient } from '../../data/api-provider'
import { useList } from '../../data/use-list'
import { recordKey as keyOf } from '../../live/model-helpers'
import { useToast } from '../../toasts/toast-provider'
import { keyValue } from '../create/create-values'
import { refusalReason } from '../displays/board-columns'
import { useAdminMeta } from '../meta-gate'
import { useRefreshResource } from '../pages/use-layout-data'
import { ownPositionFilter } from './conversation-reads'
import { saveSetting, valueBeforeSetting, type SettingStore, type SettingValues } from './notification-setting'
import { text } from './messages'

type Props = {
  /** The page's notification setting, none for a conversation that keeps none. */
  setting: NotificationSettingModel | undefined
  /** The record the conversation is of. */
  owner: ResourceModel
  recordKey: string
  me: string | undefined
}

/**
 * The reader's own notification setting for a record: the levels offered, each named by its value label in the setting
 * resource's view, the level and mute they chose, and `save` to change either. Before they choose, each shows the value
 * a create gives it. Undefined without a setting, for a visitor and when the reader cannot read the resource. A
 * refused change keeps what was there and shows the server's reason in a toast; a taken one reads the resource again,
 * so the sidebar follows it too.
 */
export const useNotificationSetting = ({ setting, owner, recordKey, me }: Props) => {
  const client = useClient()
  const toast = useToast()
  const refresh = useRefreshResource()
  const { resources, views } = useAdminMeta()
  const [saving, setSaving] = useState(false)
  const model = setting && resources[setting.resource]
  const author = model?.author
  const kept = setting !== undefined && model !== undefined && author !== undefined && me !== undefined
  const list = useList(setting?.resource ?? '', { filter: kept ? ownPositionFilter(setting, recordKey, author, me) : undefined, pageSize: 1, enabled: kept })
  if (!kept) return

  const row = list.items[0]
  const found = row && encodeKey(keyOf(model, row))
  const store: SettingStore = {
    find: async () => {
      const { items } = await client.list(setting.resource, { filter: ownPositionFilter(setting, recordKey, author, me), pageSize: 1 })
      return items[0] && encodeKey(keyOf(model, items[0]))
    },
    create: (values) => client.create(setting.resource, { [setting.field]: keyValue(owner, recordKey), ...values }),
    update: (key, values) => client.update(setting.resource, key, values, '*'),
  }
  const save = (values: SettingValues) => {
    setSaving(true)
    void saveSetting(store, found, values)
      .then(
        () => refresh(setting.resource),
        (error: unknown) => toast.show({ state: 'error', title: text('notificationsNotSaved'), description: refusalReason(error) }),
      )
      .finally(() => setSaving(false))
  }

  const valueOf = (name: string) => (row ? row[name] : valueBeforeSetting(model.fields[name]))
  const level = setting.level
  const labels = level === undefined ? undefined : views[setting.resource]?.fields[level]?.valueLabels
  const levels = level === undefined ? [] : (model.fields[level]?.enumValues ?? []).map((value) => ({ value, label: enumLabel(value, labels) }))
  return {
    // A failed read would show the create's values for what the reader chose, so the bell waits for a read that worked
    ready: list.data !== undefined,
    levels,
    level: level === undefined ? undefined : valueOf(level),
    muted: setting.muted === undefined ? undefined : valueOf(setting.muted) === true,
    saving,
    setLevel: (value: string) => save({ [level!]: value }),
    setMuted: (muted: boolean) => save({ [setting.muted!]: muted }),
  }
}
