import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { isApiError } from '@protobase/client'
import type { EditFieldProps } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { useClient } from '../../../data/api-provider'
import { cn } from '../../../lib/cn'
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
import { isLostAnswer } from '../../lost-answer'
import { useAdminMeta } from '../../meta-gate'
import { useActionRan } from '../action-ran'
import { readsEnded } from '../reads-ended'
import { useLayoutRecord } from '../record-scope'
import { useHeld } from '../use-held'
import { useRefreshPage, useRefreshResource } from '../use-layout-data'
import { propsOf, type BlockProps } from './block-props'
import { etagToSend, keepSaved, queueSave, useRecordSaves } from './record-saves'

/**
 * An `EditField` block: a field of the record around it, edited in place by its field type's editor and saved with that
 * record's ETag, as a list cell saves: a built-in switch or choice as it changes, any other on Enter or as the focus
 * leaves it, each save after the one before it answered, with the ETag that one gave, following the field's change rules, whose dialog's fields save in the same write. A saved
 * change counts as one done on the record, so a `ShownFile` around it moves on as it does after an action, once the
 * record and the page read again. A field a press changes, or one with change rules, is held from the press until then,
 * so a second press never acts on what the page showed before; a typed one keeps taking what is typed. A refused save
 * puts the value back and says why; a caller who may not change the record sees the value alone.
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
  // The record's saves, shared with every EditField of it, and the version the page shows now, which a queued save reads
  const savesOf = useRecordSaves()
  const shownEtag = useRef<string | undefined>(undefined)
  shownEtag.current = scope?.etag
  const box = useRef<HTMLDivElement>(null)
  const { held, holding, hold, gone } = useHeld()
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
  const saves = savesOf(model.name, of)
  const save = async (values: Record<string, unknown>) => {
    setSaved({ of, ...(from && { from }), values: { ...saved.values, ...values }, ...(saved.etag && { etag: saved.etag }) })
    const shown = shownEtag.current
    const etag = etagToSend(saves, shown)
    try {
      const stored = await client.update(model.name, recordKey(model, scope.record), values, etag)
      keepSaved(saves, { shown, sent: etag, given: stored.etag })
      setSaved({ of, ...(from && { from }), values: Object.fromEntries(Object.keys(values).map((name) => [name, stored.record[name]])), ...(stored.etag && { etag: stored.etag }) })
      return stored.record as Record<string, unknown>
    } catch (error) {
      setSaved({ of, values: {} })
      // With no answer it may have saved or not: the page reads the record again, and the next save goes on from that
      if (isLostAnswer(error)) {
        saves.saved = undefined
        void refresh(model.name)
        toast.show({ state: 'error', title: text('couldNotSave'), description: text('noAnswer') })
        return
      }
      if (!isApiError(error)) throw error
      // Changed by someone else: the page reads the record again, and the next save goes on from what it reads
      if (error.status === 412) {
        saves.saved = undefined
        void refresh(model.name)
      }
      toast.show({ state: 'error', title: text(error.status === 412 ? 'changedBySomeoneElse' : 'couldNotSave'), description: error.errors.find((entry) => entry.field === source)?.message ?? error.message })
      return
    }
  }
  // A save waits for the record's saves before it, so each sends the ETag the one before it gave
  const queued = (values: Record<string, unknown>) => queueSave(saves, () => save(values))
  // The same write may change the page's own record, such as a go its last verdict decides, so the page reads again too,
  // and the save is told once it has: a change rule then reads `@root` as it is, and a `ShownFile` moves on to a page that shows it
  const saveAndRead = async (values: Record<string, unknown>) => {
    const stored = await queued(values)
    if (!stored) return
    await readsEnded(Promise.all([refresh(model.name), refreshPage()]))
    if (!gone()) heard?.({ name: `edit_${source}`, label: shownLabel, bulk: false, run: { kind: 'update', values } } satisfies ActionModel, scope)
    return stored
  }
  const instant = !hints?.widget && (field.type === 'boolean' || field.type === 'enum')
  // A change a rule may judge, or one a press makes, waits for the one before it; what is typed never waits
  const holds = instant || (hints?.onChange?.length ?? 0) > 0
  const shownDraft = draft?.of === of ? draft.value : toFieldDraft(field, record[source])
  const commit = (value: unknown) => {
    if (holds && holding()) return
    setDraft(undefined)
    if (!differs(field, value, record[source])) return
    const values = { [source]: toPatchValue(field, value) }
    void (holds ? hold(() => saveAndRead(values)) : saveAndRead(values))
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
    <div className={cn(className, held && 'opacity-60')} aria-busy={held || undefined}>
      <ChangeHostProvider
        value={{
          model,
          record,
          held: holding,
          write: (drafts, rule) =>
            hold(async () => {
              const stored = await saveAndRead(patchOf(drafts))
              if (stored) await follow(rule, stored)
            }),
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
