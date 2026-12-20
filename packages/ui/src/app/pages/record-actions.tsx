import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { topBarButton, useTopBarSlot } from '../../app-shell'
import type { LiveRecord } from '../../data/use-record'
import type { ActionModel, AppAddress, ResourceModel } from '@protobase/schema'
import { ActionMenu, ActionRail, type RailAction } from '../../record-view'
import { RouteLink } from '../../primitives/route-link'
import { actionIcon } from '../action-icon'
import { AppLink, useAppAddress } from '../use-app-address'
import { text } from '../record-messages'
import { actionLink } from './action-link'
import { ActionPrompt, asksFirst, isDanger } from './action-prompt'
import type { FlowAnswers } from '../dialogs/flow-steps'
import { useActionRunner } from './use-run-action'

type RecordActionsProps = { model: ResourceModel; stored: LiveRecord; recordKey: string; edit?: AppAddress; onDelete?: () => void }

/**
 * The record page's actions, for a rail or a focus page's bar: Edit, a link to the form at `edit`, when the page offers
 * it; the view's named actions, run like the Action block runs them, a delete among them returning to the list, a
 * delete and a danger one in red; and the record's own Delete, `onDelete`, unless a named action deletes already.
 * `prompt` is what asks before an action runs, drawn wherever the actions are.
 */
export const useRecordActions = ({ model, stored, recordKey, edit, onDelete }: RecordActionsProps) => {
  const app = useAppAddress()
  const { go } = app
  const scope = { model, record: stored.record, key: recordKey, etag: stored.etag, permissions: stored.permissions }
  const runner = useActionRunner(model.name, scope, (action) => action.run?.kind === 'delete' && go({ kind: 'list', resource: model.name }, { replace: true }))
  const [asking, setAsking] = useState<ActionModel>()
  // What a flow's calls before its dialog answered, which its later steps read
  const [led, setLed] = useState<FlowAnswers>()
  // A flow's leading calls run first; it opens its dialog only once they succeeded, going on from what they answered
  const ask = (action: ActionModel, answers: FlowAnswers | undefined) => {
    if (!answers) return
    setLed(answers)
    setAsking(action)
  }
  const named = runner.actions.map((action): RailAction => {
    const blocked = runner.blocked(action)
    // A link that can be followed is a link, looking as the rail's buttons do; a disabled one stays a disabled button
    const link = action.run?.kind === 'link' && !blocked ? actionLink(action.run, stored.record, app, action.reload === true) : undefined
    return {
      name: action.label,
      declared: action.name,
      icon: actionIcon(action.icon),
      blocked,
      running: runner.running === action.name,
      ...(isDanger(action) && { tone: 'danger' as const }),
      onRun: () => (asksFirst(action) ? void runner.lead(action).then((answers) => ask(action, answers)) : void runner.run(action)),
      ...(link && { render: ({ className, children, role }) => <RouteLink to={link} role={role} className={className}>{children}</RouteLink> }),
    }
  })
  const deletes = runner.actions.some((action) => action.run?.kind === 'delete')
  const actions: RailAction[] = [
    ...(edit ? [{ name: text('edit'), icon: Pencil, render: ({ className, children, role }) => <AppLink to={edit} role={role} className={className}>{children}</AppLink> } satisfies RailAction] : []),
    ...named,
    ...(onDelete && !deletes ? [{ name: text('delete'), icon: Trash2, tone: 'danger' as const, onRun: onDelete }] : []),
  ]
  const prompt = asking && (
    <ActionPrompt
      action={asking}
      label={asking.label}
      danger={isDanger(asking)}
      records={[stored.record]}
      draftKey={`${model.name}:${JSON.stringify(recordKey)}:${asking.name}`}
      scope={scope}
      {...(led && { led })}
      onCancel={() => setAsking(undefined)}
      onConfirm={() => {
        setAsking(undefined)
        void runner.run(asking)
      }}
      onSubmit={async (values) => {
        await runner.submit(asking, values)
        setAsking(undefined)
      }}
      onFlow={(calls, answers, last) => runner.submitFlow(asking, calls, answers, last)}
      onDone={() => setAsking(undefined)}
    />
  )
  return { actions, prompt }
}

/**
 * The record page's actions in one rail. On a mobile screen they sit in the top bar's menu instead, at hand however
 * long the record is, when the shell has a top bar.
 */
export const RecordActions = (props: RecordActionsProps) => {
  const slot = useTopBarSlot()
  const { actions, prompt } = useRecordActions(props)
  // A flow's dialog stays open though its own leading call took away the last button
  if (actions.length === 0) return prompt || null
  return (
    <>
      <div className={slot ? 'max-md:hidden' : undefined}>
        <ActionRail actions={actions} />
      </div>
      {slot && createPortal(<ActionMenu actions={actions} label={text('recordActions')} className={topBarButton} />, slot)}
      {prompt}
    </>
  )
}
