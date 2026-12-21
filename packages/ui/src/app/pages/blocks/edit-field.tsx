import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { isApiError } from '@protobase/client'
import type { EditFieldProps } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { useClient } from '../../../data/api-provider'
import { differs, isEditable, toFieldDraft, toPatchValue } from '../../../live/field-values'
import { inChangeConfirm } from '../../change-confirm/use-change-confirm'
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
import { useRefreshPage, useRefreshResource } from '../use-layout-data'
import { propsOf, type BlockProps } from './block-props'

/**
 * An `EditField` block: a field of the record around it, edited in place by its field type's editor and saved with that
 * record's ETag, as a list cell saves: a built-in switch or choice as it changes, any other on Enter or as the focus
 * leaves it, each save after the one before it answered, with the ETag that one gave, following the field's change rules, whose dialog's fields save in the same write. A saved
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
  const refreshPage = useRefreshPage()
  // What this block saved of which record since it was read, and the ETag it saved it at
  const [kept, setSaved] = useState<{ of: string; from?: string; values: Record<string, unknown>; etag?: string }>({ of: '', values: {} })
  // What is typed and not saved yet, of which record
  const [draft, setDraft] = useState<{ of: string; value: unknown }>()
  // The saves one after another, and the ETag the last one gave, which the next one sends
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const lastEtag = useRef<{ of: string; etag?: string }>(undefined)
  const box = useRef<HTMLDivElement>(null)
  // The server refuses one outside a record as it starts
  if (!scope) return null
  const { model } = scope
  // What it saved of another record, such as the one a ShownFile showed before, is no value of this one, nor of a
  // version of this one read since that is neither the one it saved over nor the one it saved
  const of = JSON.stringify(scope.key)
  const current = kept.of === of && (scope.etag === kept.from || scope.etag === kept.etag)
  const saved = current ? kept : { values: {} as Record<string, unknown>, etag: undefined }
  const from = scope.etag
  const field = model.fields[source]
  if (!field) return null
  const hints = views[model.name]?.fields[source]
  const shownLabel = typeof label === 'string' ? label : (hints?.label ?? humanize(source))
  const record = { ...scope.record, ...saved.values }
  const writable = scope.permissions?.update !== false && isEditable(field, hints)

  // One write of the values, patch values by field; resolves to the record as saved, or to nothing when refused
  const save = async (values: Record<string, unknown>) => {
    setSaved({ of, ...(from && { from }), values: { ...saved.values, ...values }, ...(saved.etag && { etag: saved.etag }) })
    const etag = lastEtag.current?.of === of ? lastEtag.current.etag : undefined
    try {
      const stored = await client.update(model.name, recordKey(model, scope.record), values, etag ?? saved.etag ?? scope.etag ?? '*')
      lastEtag.current = { of, ...(stored.etag && { etag: stored.etag }) }
      setSaved({ of, ...(from && { from }), values: Object.fromEntries(Object.keys(values).map((name) => [name, stored.record[name]])), ...(stored.etag && { etag: stored.etag }) })
      // The same write may change the page's own record, such as a go its last verdict decides, so the page reads again too
      void Promise.all([refresh(model.name), refreshPage()])
      heard?.({ name: `edit_${source}`, label: shownLabel, bulk: false, run: { kind: 'update', values } } satisfies ActionModel, scope)
      return stored.record as Record<string, unknown>
    } catch (error) {
      if (!isApiError(error)) throw error
      setSaved({ of, values: {} })
      toast.show({ state: 'error', title: text(error.status === 412 ? 'changedBySomeoneElse' : 'couldNotSave'), description: error.errors.find((entry) => entry.field === source)?.message ?? error.message })
      return
    }
  }
  // A save waits for the one before it, so each sends the ETag that one gave
  const queued = (values: Record<string, unknown>) => {
    const next = queue.current.then(() => save(values))
    queue.current = next
    return next
  }
  const instant = !hints?.widget && (field.type === 'boolean' || field.type === 'enum')
  const shownDraft = draft?.of === of ? draft.value : toFieldDraft(field, record[source])
  const commit = (value: unknown) => {
    setDraft(undefined)
    if (differs(field, value, record[source])) void queued({ [source]: toPatchValue(field, value) })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // The keys of the question a change asks are its dialog's own, and Enter in a box of several lines starts a line
    if (event.key !== 'Enter' || inChangeConfirm(event.target) || event.target instanceof HTMLTextAreaElement || draft?.of !== of) return
    event.preventDefault()
    commit(draft.value)
  }
  const onBlur = (event: FocusEvent) => {
    if (draft?.of === of && !box.current?.contains(event.relatedTarget as Node | null) && !inChangeConfirm(event.relatedTarget)) commit(draft.value)
  }
  const patchOf = (drafts: Readonly<Record<string, unknown>>) => Object.fromEntries(Object.entries(drafts).map(([name, draft]) => [name, toPatchValue(model.fields[name]!, draft)]))

  return (
    <div className={className}>
      <ChangeHostProvider
        value={{
          model,
          record,
          write: async (drafts, rule) => {
            const stored = await queued(patchOf(drafts))
            if (stored) await follow(rule, stored)
          },
        }}
      >
        <Field name={source} label={shownLabel} readOnly={!writable}>
          <div ref={box} className="contents" onKeyDown={onKeyDown} onBlur={onBlur}>
            <FieldEditor
              field={field}
              {...(hints && { hints })}
              value={shownDraft}
              stored={scope.record[source]}
              resource={model.name}
              record={record}
              locked={!writable}
              {...(control && { control })}
              onChange={(next) => (instant ? commit(next) : setDraft({ of, value: next }))}
            />
          </div>
        </Field>
      </ChangeHostProvider>
    </div>
  )
}
