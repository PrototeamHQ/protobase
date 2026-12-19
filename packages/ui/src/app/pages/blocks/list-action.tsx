import { useState } from 'react'
import { actionFor, scopeValue, type ActionProps } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { fillText, valueText } from '@protobase/schema/internal'
import { useValueScope } from '../../dialogs/form-scope'
import { Button } from '../../../primitives/button'
import { text } from '../../list-messages'
import { useAdminMeta } from '../../meta-gate'
import { useRecordTitle } from '../../titles/record-titles'
import { ActionPrompt, asksFirst, isDanger, opensDialog } from '../action-prompt'
import { scopeOf } from '../use-layout-data'
import { quoted, useActionRunner } from '../use-run-action'

type ListActionProps = Omit<ActionProps, 'resource'> & { model: ResourceModel; items: readonly unknown[]; className?: string }

/**
 * A button for a named action of `model`'s view that runs on each record of the list it sits in, as a list's selection
 * does: on those it applies to, counted in its label ("Approve (3)") unless `count` is false, asking its question or
 * inputs once under `title`, its slots filled from the record around the list, a checklist's boxes shared by several
 * records once, and refusing and naming those the person may not change. When it applies to none of the records, an
 * action that is disabled rather than hidden where its `when` fails (`otherwise: 'disable'`) shows disabled with its
 * reason; nothing otherwise, when the list is empty, when the view has no such action or when it is a link.
 */
export const ListActionButton = ({ model, items, name, label, variant, count, title, className }: ListActionProps) => {
  const { views, resources } = useAdminMeta()
  const runner = useActionRunner(model.name, undefined)
  const titleOf = useRecordTitle()
  const scope = useValueScope()
  const [asking, setAsking] = useState(false)
  const action = views[model.name]?.actions?.find((entry) => entry.name === name)
  // A flow's dialog opens on one record, not on each of a list's
  if (!action || action.run?.kind === 'link' || opensDialog(action)) return null
  const records = items.map((item) => scopeOf(model, item as Record<string, unknown>))
  const on = records.filter((record) => runner.verdictOn(action, record) !== 'skip')
  const named = label ?? action.label
  if (on.length === 0) {
    // Disabled on a record it shows on, with why: the first such record's reason
    const disabled = action.otherwise === 'disable' ? records.find((record) => actionFor(action, record.record, resources) !== undefined) : undefined
    const reason = disabled && runner.blockedOn(action, disabled)
    if (!reason) return null
    return (
      <Button size="sm" variant={variant ?? action.variant ?? 'secondary'} className={className} disabled title={reason}>
        {named}
      </Button>
    )
  }
  const skipped = records.length - on.length
  const shown = count === false ? named : text('actionCount', { label: named, count: on.length })
  const asked = title === undefined ? undefined : fillText(title, (path) => valueText(scopeValue(scope, path)))
  const run = (values?: Record<string, unknown>) => runner.runEach(action, on, skipped, values)
  const start = () => (asksFirst(action) ? setAsking(true) : void run())
  return (
    <>
      <Button size="sm" variant={variant ?? action.variant ?? 'secondary'} className={className} loading={runner.running === name} onClick={start}>
        {shown}
      </Button>
      {asking && (
        <ActionPrompt
          action={action}
          label={shown}
          {...(asked !== undefined && { title: asked })}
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
