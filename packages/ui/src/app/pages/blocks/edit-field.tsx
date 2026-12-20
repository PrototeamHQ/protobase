import { useState } from 'react'
import { isApiError } from '@protobase/client'
import type { EditFieldProps } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { useClient } from '../../../data/api-provider'
import { isEditable, toFieldDraft, toPatchValue } from '../../../live/field-values'
import { recordKey } from '../../../live/model-helpers'
import { humanize } from '../../../live/naming'
import { Field } from '../../../record-view'
import { useToast } from '../../../toasts'
import { ChangeHostProvider } from '../../change-rules/change-host'
import { useFollowRule } from '../../change-rules/use-follow-rule'
import { FieldEditor } from '../../field-editor'
import { text } from '../../list-edit/messages'
import { useAdminMeta } from '../../meta-gate'
import { useActionRan } from '../action-ran'
import { useLayoutRecord } from '../record-scope'
import { useRefreshResource } from '../use-layout-data'
import { propsOf, type BlockProps } from './block-props'

/**
 * An `EditField` block: a field of the record around it, edited in place by its field type's editor and saved at once
 * with that record's ETag, following the field's change rules, whose dialog's fields save in the same write. A saved
 * change counts as one done on the record, so a `ShownFile` around it moves on as it does after an action. A refused
 * save puts the value back and says why; a caller who may not change the record sees the value alone.
 */
export const EditFieldBlock = ({ node, className }: BlockProps) => {
  const { source, label, control } = propsOf<EditFieldProps>(node)
  const scope = useLayoutRecord()
  const { views } = useAdminMeta()
  const client = useClient()
  const toast = useToast()
  const refresh = useRefreshResource()
  const follow = useFollowRule()
  const heard = useActionRan()
  // What this block saved since the record was read, and the ETag it saved it at
  const [saved, setSaved] = useState<{ values: Record<string, unknown>; etag?: string }>({ values: {} })
  // The server refuses one outside a record as it starts
  if (!scope) return null
  const { model } = scope
  const field = model.fields[source]
  if (!field) return null
  const hints = views[model.name]?.fields[source]
  const shownLabel = typeof label === 'string' ? label : (hints?.label ?? humanize(source))
  const record = { ...scope.record, ...saved.values }
  const writable = scope.permissions?.update !== false && isEditable(field, hints)

  // One write of the values, patch values by field; resolves to the record as saved, or to nothing when refused
  const save = async (values: Record<string, unknown>) => {
    setSaved((current) => ({ ...current, values: { ...current.values, ...values } }))
    try {
      const stored = await client.update(model.name, recordKey(model, scope.record), values, saved.etag ?? scope.etag ?? '*')
      setSaved({ values: Object.fromEntries(Object.keys(values).map((name) => [name, stored.record[name]])), ...(stored.etag && { etag: stored.etag }) })
      void refresh(model.name)
      heard?.({ name: `edit_${source}`, label: shownLabel, bulk: false } satisfies ActionModel, scope)
      return stored.record as Record<string, unknown>
    } catch (error) {
      if (!isApiError(error)) throw error
      setSaved({ values: {} })
      toast.show({ state: 'error', title: text(error.status === 412 ? 'changedBySomeoneElse' : 'couldNotSave'), description: error.errors.find((entry) => entry.field === source)?.message ?? error.message })
      return
    }
  }
  const patchOf = (drafts: Readonly<Record<string, unknown>>) => Object.fromEntries(Object.entries(drafts).map(([name, draft]) => [name, toPatchValue(model.fields[name]!, draft)]))

  return (
    <div className={className}>
      <ChangeHostProvider
        value={{
          model,
          record,
          write: async (drafts, rule) => {
            const stored = await save(patchOf(drafts))
            if (stored) await follow(rule, stored)
          },
        }}
      >
        <Field name={source} label={shownLabel} readOnly={!writable}>
          <FieldEditor
            field={field}
            {...(hints && { hints })}
            value={toFieldDraft(field, record[source])}
            stored={scope.record[source]}
            resource={model.name}
            record={record}
            locked={!writable}
            {...(control && { control })}
            onChange={(draft) => void save({ [source]: toPatchValue(field, draft) })}
          />
        </Field>
      </ChangeHostProvider>
    </div>
  )
}
