import { runningProps, useActionLook } from '../action-look'
import { useState } from 'react'
import { actionFor, heldDisables, scopeValue } from '@protobase/layout'
import type { DrawnActionProps } from './drawn-action'
import type { ResourceModel } from '@protobase/schema'
import { valueText } from '@protobase/schema/internal'
import { useValueScope } from '../../dialogs/form-scope'
import { useReaderLookup } from '../reader-lookup'
import { Button } from '../../../primitives/button'
import { text } from '../../list-messages'
import { useAdminMeta } from '../../meta-gate'
import { useRecordTitle } from '../../titles/record-titles'
import { ActionPrompt, asksFirst, isDanger, opensDialog } from '../action-prompt'
import { scopeOf } from '../use-layout-data'
import { quoted, useActionRunner } from '../use-run-action'
import { filledWording } from '../action-wording'
import { RecordScope } from '../record-scope'
import { text as pageText } from '../messages'
import { ActionButton } from './action-button'
import { BlockedAction } from './blocked-action'
import { listReadiness } from './list-readiness'

type ListActionProps = Omit<DrawnActionProps, 'resource'> & { model: ResourceModel; items: readonly unknown[]; className?: string }

/**
 * A button for a named action of `model`'s view that runs on each record of the list it sits in, as a list's selection
 * does: on those it applies to, counted in its label ("Approve (3)") unless `count` is false, asking its question or
 * inputs once under `title`, its slots filled from the record around the list, a checklist's boxes shared by several
 * records once, and refusing and naming those the person may not change. When it applies to none of the records, an
 * action that is disabled rather than hidden where its `when` fails (`otherwise: 'disable'`) shows disabled with its
 * reason; nothing otherwise, when the list is empty, when the view has no such action or when it is a link. A record a
 * condition of the block's `disable` holds on is not ready, and with `all` it runs only once every record is: until
 * then it shows disabled with why, and opens a dialog that says so, offering the actions those conditions name on their
 * records. `intro` and `inputs` word its dialog.
 */
export const ListActionButton = ({ model, items, name, label, variant, count, title, disable, all = false, intro, inputs, submitDisabled, submit, initialFocus, className }: ListActionProps) => {
  const { views, resources } = useAdminMeta()
  const runner = useActionRunner(model.name, undefined)
  const look = useActionLook()
  const titleOf = useRecordTitle()
  const scope = useValueScope(disable)
  // A disable condition's @user and @session paths read the person reading
  const readerLookup = useReaderLookup()
  const [asking, setAsking] = useState(false)
  const action = views[model.name]?.actions?.find((entry) => entry.name === name)
  // A flow's dialog opens on one record, not on each of a list's
  if (!action || action.run?.kind === 'link' || opensDialog(action)) return null
  const records = items.map((item) => scopeOf(model, item as Record<string, unknown>))
  const named = label ?? action.label
  const shownVariant = variant ?? action.variant ?? 'secondary'
  const nameOf = (record: (typeof records)[number]) => quoted(titleOf(model, views[model.name], record.record, record.key))
  const value = (path: string) => valueText(scopeValue(scope, path))
  const wording = filledWording({ title, intro, inputs, submitDisabled, submit, initialFocus }, value)
  const readiness = listReadiness(
    records.map((record) => {
      // All or none takes no record the person may not change, where a run on each refuses it and runs on the rest
      const verdict = runner.verdictOn(action, record)
      const runs = all ? verdict === 'run' : verdict !== 'skip'
      const why = runs ? undefined : `${nameOf(record)}: ${runner.blockedOn(action, record) ?? pageText('doesNotApply')}`
      return { record, runs, ...(why !== undefined && { why }), held: heldDisables(disable, record.record, (path) => readerLookup(path, (other) => scopeValue(scope, other))) }
    }),
    all,
  )
  if (readiness.blocked) {
    const several = new Set(readiness.blocked.offers.map((entry) => entry.offer)).size < readiness.blocked.offers.length
    const offers = readiness.blocked.offers.map(({ offer, record }) => (
      <RecordScope key={`${offer}:${record.key}`} value={record}>
        <ActionButton name={offer} variant="primary" {...(several && { about: nameOf(record) })} />
      </RecordScope>
    ))
    return <BlockedAction label={named} variant={shownVariant} wording={wording} reasons={readiness.blocked.reasons} looksEnabled={readiness.blocked.looksEnabled === true} {...(wording.title !== undefined && { title: wording.title })} offers={offers} {...(className !== undefined && { className })} />
  }
  const on = readiness.on
  if (on.length === 0) {
    // Disabled on a record it shows on, with why: the first such record's reason
    const disabled = action.otherwise === 'disable' ? records.find((record) => actionFor(action, record.record, resources, record.permissions?.actions) !== undefined) : undefined
    const reason = disabled && runner.blockedOn(action, disabled)
    if (!reason) return null
    return (
      <Button size={look.size} variant={shownVariant} className={className} disabled title={reason}>
        {named}
      </Button>
    )
  }
  const skipped = records.length - on.length
  const shown = count === false ? named : text('actionCount', { label: named, count: on.length })
  const run = (values?: Record<string, unknown>) => runner.runEach(action, on, skipped, values)
  const start = () => (asksFirst(action) ? setAsking(true) : void run())
  return (
    <>
      <Button size={look.size} variant={shownVariant} className={className} {...runningProps(look, runner.running === name)} onClick={start}>
        {shown}
      </Button>
      {asking && (
        <ActionPrompt
          action={action}
          label={shown}
          {...(wording.title !== undefined && { title: wording.title })}
          wording={wording}
          danger={variant === 'danger' || (variant === undefined && isDanger(action))}
          records={on.map((record) => record.record)}
          names={on.map((record) => quoted(titleOf(model, views[model.name], record.record, record.key)))}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            void run()
          }}
          onSubmit={async (values) => {
            setAsking(false)
            await run(values)
          }}
        />
      )}
    </>
  )
}
