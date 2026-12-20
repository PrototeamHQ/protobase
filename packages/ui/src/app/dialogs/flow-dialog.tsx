import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useDialogOpen } from '../state/page-state'
import { fillProps, type LayoutNode, type ReadPlan } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { Button } from '../../primitives/button'
import { ResponsiveDialog } from '../../primitives/responsive-dialog'
import { useActionMailbox } from '../../mailbox/use-action-mailbox'
import { useAdminMeta } from '../meta-gate'
import { useAppTexts, withPropTexts } from '../pages/app-texts'
import { text } from '../pages/messages'
import { PlanReadsProvider } from '../pages/plan-reads'
import { RootRecordScope, valueScopeOf, type LayoutRecord } from '../pages/record-scope'
import { RenderNode } from '../pages/render-node'
import { InResource } from '../pages/in-resource'
import { FormErrors } from './errors-block'
import { failureErrors } from './form-errors'
import { FlowFormProvider, useFlowForm } from './flow-form'
import { flowParts, type CallStep, type FlowAnswers } from './flow-steps'

type FlowDialogProps = {
  action: ActionModel
  label: string
  danger?: boolean
  /** The record the flow runs on, which the dialog's `{{…}}` read. */
  scope: LayoutRecord | undefined
  onCancel: () => void
  /** Runs the calls of a dialog's button with what was answered; `last` for the flow's last dialog. A failure it throws keeps the dialog open. */
  onCalls: (calls: CallStep[], answers: FlowAnswers, last: boolean) => Promise<void>
  /** Called once the last dialog's calls succeeded. */
  onDone: () => void
}

// The errors no input claims, first in the form while no `<Errors />` shows them
const DefaultErrors = () => (useFlowForm()?.errorsPlaced ? null : <FormErrors />)

/**
 * The dialogs of a flow action, one after another on the record: each draws its layout, asks its inputs and shows its
 * reads, and its button, which reads the action's label, checks the answers and runs the calls up to the next dialog.
 * While those run the dialog stays open, and a call's problem shows in it; the flow ends after the last.
 */
export const FlowDialog = (props: FlowDialogProps) =>
  // A flow's dialogs are content of the resource it runs on, wherever its action is drawn
  props.scope ? (
    <InResource resource={props.scope.model.name}>
      <FlowDialogs {...props} />
    </InResource>
  ) : (
    <FlowDialogs {...props} />
  )

const FlowDialogs = ({ action, label, danger, scope, onCancel, onCalls, onDone }: FlowDialogProps) => {
  const { dialogs = [] } = useAdminMeta()
  const texts = useAppTexts()
  const formId = useId()
  const steps = action.run?.kind === 'flow' ? action.run.steps : []
  const { parts } = flowParts(steps)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<FlowAnswers>({ form: {}, data: {} })
  const [failure, setFailure] = useState<unknown>()
  const [running, setRunning] = useState(false)
  const mailbox = useActionMailbox(action, failure)
  // Open over the page, which `@dialog.open` reads
  useDialogOpen()
  // Whether the dialog is still open: one closed while its calls ran leaves what is open now alone when they end
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  const part = parts[index]
  const model = dialogs.find((dialog) => dialog.name === part?.dialog && dialog.resource === scope?.model.name)
  // Its title and description, filled from the record and in the reader's language
  const root = useMemo(() => model && withPropTexts(fillProps(model.tree as LayoutNode, valueScopeOf(scope ? [{ ...scope, root: true }] : [])), texts), [model, scope, texts])
  if (!part || !model || !root) throw new Error(`The flow "${action.name}" opens dialog "${part?.dialog}", which /meta did not send for ${scope?.model.name}`)
  const last = index === parts.length - 1

  const body = (
    <FlowFormProvider key={index} tree={model.tree as LayoutNode}>
      {(form) => {
        const submit = async () => {
          setFailure(undefined)
          if (form.busy || !form.check() || mailbox.blocked) return
          setRunning(true)
          // Its send, which `@form.sending`, `@form.sent` and `@form.failed` read
          form.report('sending')
          const reached = { form: { ...answers.form, ...form.values }, data: { ...answers.data, ...form.data } }
          await onCalls(part.calls, reached, last).then(
            () => {
              if (!open.current) return
              form.report('sent')
              if (last) return onDone()
              setAnswers(reached)
              setIndex(index + 1)
            },
            (error: unknown) => {
              if (!open.current) return
              form.report('failed')
              form.fail(failureErrors(error))
              setFailure(error)
            },
          )
          setRunning(false)
        }
        return (
          <ResponsiveDialog
            title={String(root.props.title)}
            description={typeof root.props.description === 'string' ? root.props.description : undefined}
            open
            onClose={onCancel}
            actions={
              <>
                <Button onClick={onCancel}>{text('cancel')}</Button>
                <Button variant={danger ? 'danger' : 'primary'} type="submit" form={formId} loading={running} disabled={form.blocked || form.busy || mailbox.blocked}>
                  {label}
                </Button>
              </>
            }
          >
            {/* The form checks its answers itself and words what it refuses, under each input */}
            <form
              id={formId}
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                void submit()
              }}
            >
              <DefaultErrors />
              {mailbox.notice}
              <PlanReadsProvider tree={model.tree as LayoutNode} plan={model.reads as ReadPlan | undefined}>
                <RenderNode node={model.tree as LayoutNode} at="" />
              </PlanReadsProvider>
            </form>
          </ResponsiveDialog>
        )
      }}
    </FlowFormProvider>
  )
  return scope ? <RootRecordScope value={scope}>{body}</RootRecordScope> : body
}
