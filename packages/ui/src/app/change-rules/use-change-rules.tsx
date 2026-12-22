import { useContext, useMemo, useState, type ComponentType } from 'react'
import { readerConditionValues } from '@protobase/layout'
import { MetaContext } from '../../data/meta-context'
import type { FieldChangeRule, FieldModel, FieldViewModel } from '@protobase/schema'
import { Button } from '../../primitives/button'
import { Dialog } from '../../primitives/dialog'
import { text } from '../change-confirm/messages'
import { toFieldDraft } from '../../live/field-values'
import { recordId } from '../../live/model-helpers'
import { humanize } from '../../live/naming'
import { useChangeHost } from './change-host'
import { rootRecordOf, useScopeStack } from '../pages/record-scope'
import { asksFirst, pickRule } from './pick-rule'

/** What draws one of the fields a rule's dialog asks for: the form's own field editor. */
export type RuleFieldEditor = ComponentType<{ field: FieldModel; hints?: FieldViewModel; value: unknown; stored: unknown; resource: string; record: Record<string, unknown>; onChange: (value: unknown) => void }>

type ChangeRulesParams = { field: FieldModel; hints?: FieldViewModel; onChange: (value: unknown) => void; editor: RuleFieldEditor; hintsOf: (name: string) => FieldViewModel | undefined }

/**
 * The field's `onChange` with its change rules (`.onChange([...])`): a change the first holding rule asks about opens
 * its dialog, whose submit writes the new value and its fields together where the field's record is edited, and Cancel
 * drops, keeping the field's value; a rule that asks nothing writes at once. The host runs the rule's calls and go step
 * once the write saved. Without a rule that holds, or outside a record's form or list, the change goes on as it is.
 * A change while the host is held is dropped, and a dialog closes unanswered once another record is edited here.
 */
export const useChangeRules = ({ field, hints, onChange, editor: FieldEditor, hintsOf }: ChangeRulesParams) => {
  const host = useChangeHost()
  // The record page's own record, which a rule's `@root.<field>` reads
  const root = rootRecordOf(useScopeStack())
  // What the session says of the person, which a rule's `@user.<name>` and `@session.<name>` read
  const reader = useContext(MetaContext)?.reader
  const readerValues = useMemo(() => readerConditionValues(reader), [reader])
  // The record edited here, which a dialog is opened on
  const of = host && recordId(host.model, { ...host.record })
  const [opened, setAsking] = useState<{ of: string; rule: FieldChangeRule; next: unknown; drafts: Record<string, unknown> }>()
  // A dialog asks about the record it opened on: on another, such as the next file a `ShownFile` shows, its answer would be written to the wrong one
  const asking = opened?.of === of ? opened : undefined
  if (opened && !asking) setAsking(undefined)

  const change = (next: unknown) => {
    if (host?.held?.()) return
    const rule = host && pickRule(hints?.onChange, host.record, field.name, next, root, readerValues)
    if (!rule) return onChange(next)
    if (!asksFirst(rule)) return void host.write({ [field.name]: next }, rule)
    setAsking({ of: of!, rule, next, drafts: Object.fromEntries((rule.fields ?? []).map((name) => [name, toFieldDraft(host.model.fields[name]!, host.record[name])])) })
  }

  const cancel = () => setAsking(undefined)
  const submit = () => {
    if (!asking || !host) return
    const { rule, next, drafts } = asking
    setAsking(undefined)
    void host.write({ ...drafts, [field.name]: next }, rule)
  }

  const dialog = asking && host && (
    <Dialog
      name="change-confirm"
      title={asking.rule.label}
      {...(asking.rule.confirm !== undefined && { description: asking.rule.confirm })}
      onClose={cancel}
      actions={
        <>
          <Button onClick={cancel}>{text('cancel')}</Button>
          <Button variant="primary" onClick={submit}>
            {asking.rule.label}
          </Button>
        </>
      }
    >
      {(asking.rule.fields ?? []).length > 0 && (
        <div className="flex flex-col gap-3">
          {asking.rule.fields!.map((name) => {
            const asked = host.model.fields[name]!
            const shown = hintsOf(name)
            return (
              <label key={name} className="flex flex-col gap-1">
                <span className="font-medium">{shown?.label ?? humanize(name)}</span>
                <FieldEditor field={asked} {...(shown && { hints: shown })} value={asking.drafts[name]} stored={host.record[name]} resource={host.model.name} record={{ ...host.record }} onChange={(value) => setAsking((current) => current && { ...current, drafts: { ...current.drafts, [name]: value } })} />
              </label>
            )
          })}
        </div>
      )}
    </Dialog>
  )

  return { onChange: change, dialog }
}
