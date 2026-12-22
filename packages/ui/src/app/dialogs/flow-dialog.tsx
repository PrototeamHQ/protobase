import { useHolds } from '../state/state-reads'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { FormButton } from '../state/form-button'
import { useStateValues } from '../state/use-state-values'
import type { DialogProps } from '@protobase/layout'
import { fillProps, lineOf, scopeValue, secretInputNames, walkTree, type LayoutNode, type ReadPlan } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import type { ActionModel } from '@protobase/schema'
import { Button } from '../../primitives/button'
import { AnchoredAsk } from '../../primitives/anchored-ask'
import { useIsDesktop } from '../../lib/use-media-query'
import { AskAnchorProvider, useAskAnchor, type AskAnchor } from '../pages/ask-anchor'
import { FlowEnded } from './flow-ended'
import { ResponsiveDialog } from '../../primitives/responsive-dialog'
import { useActionMailbox } from '../../mailbox/use-action-mailbox'
import { ConfirmSignIn } from '../confirm-sign-in'
import { useToast } from '../../toasts'
import { strongSignInMinutes } from '../strong-sign-in'
import { useAdminMeta } from '../meta-gate'
import { useAppTexts, withPropTexts } from '../pages/app-texts'
import { text } from '../pages/messages'
import { PlanReadsProvider } from '../pages/plan-reads'
import { ReadData } from '../pages/read-data'
import { RootRecordScope, useScopeStack, valueScopeOf, type LayoutRecord } from '../pages/record-scope'
import { RenderNode } from '../pages/render-node'
import { InResource } from '../pages/in-resource'
import { FormErrors } from './errors-block'
import { failureErrors } from './form-errors'
import { useDialogOpen } from '../state/page-state'
import { maskedFailure } from '../pages/action-inputs/secret-mask'
import { refusedAt, type RefusedAt } from './refused-calls'
import { FlowFormProvider, useFlowForm, withoutSecrets, type FlowFormHandle } from './flow-form'
import { flowParts, flowPath, holdsOn, type CallStep, type FlowAnswers } from './flow-steps'
import { reportFlowFailure } from './flow-report'

type FlowDialogProps = {
  action: ActionModel
  label: string
  danger?: boolean
  /** The record the flow runs on, which the dialog's `{{…}}` read. */
  scope: LayoutRecord | undefined
  /** What the flow's calls before its first dialog answered, which its later steps read. */
  led?: FlowAnswers
  onCancel: () => void
  /**
   * Runs the calls of a dialog's button with what was answered, resolving to that with the named calls' answers; `last`
   * for the flow's last dialog. A failure it throws keeps the dialog open.
   */
  onCalls: (calls: CallStep[], answers: FlowAnswers, last: boolean) => Promise<FlowAnswers>
  /** Called once the last dialog's calls succeeded. */
  onDone: () => void
}

// The errors no input claims, first in the form while no `<Errors />` shows them
const DefaultErrors = () => (useFlowForm()?.errorsPlaced ? null : <FormErrors />)

/**
 * The dialogs of a flow action, one after another on the record: each draws its layout, asks its inputs and shows its
 * reads, and its button, which reads the action's label, checks the answers and runs the calls up to the next dialog.
 * While those run the dialog stays open, and a call's problem shows in it; the flow ends after the last. A button beside
 * its own, such as "Send test email", checks the answers and runs its own calls, then says it is done, the dialog open.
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

// The dialog's buttons while `when` holds where it draws, else `without`, such as Close alone; always without one
const OwnButtonWhen = ({ when, without, children }: { when: string | undefined; without: ReactNode; children: ReactNode }) => (when === undefined ? <>{children}</> : <HoldsOr when={when} without={without}>{children}</HoldsOr>)
const HoldsOr = ({ when, without, children }: { when: string; without: ReactNode; children: ReactNode }) => <>{useHolds(when) ? children : without}</>

// The dialog, or on a wide screen the popover of an Action that asks in one, dropped from its button; a phone's sheet either way
type SurfaceProps = { anchor: AskAnchor | undefined; title: string; description: string | undefined; onClose: () => void; actions: ReactNode; closeButton?: { focus?: boolean }; keepFocus?: boolean; children: ReactNode }

// Held hidden, its reads running, until they answered, as a dialog that opens once its server is read; then the dialog,
// for good, as a read that runs again closes no dialog someone is in
const AskSurface = ({ hidden = false, ...props }: SurfaceProps & { hidden?: boolean }) => {
  const [opened, setOpened] = useState(!hidden)
  if (!hidden && !opened) setOpened(true)
  return opened ? <OpenSurface {...props} /> : <div hidden>{props.children}</div>
}

// Runs `send`, a button's press again once the person confirmed it's them, as soon as the dialog's reads have answered
const SendOnceRead = ({ busy, send }: { busy: boolean; send: () => void }) => {
  useEffect(() => {
    if (!busy) send()
  }, [busy])
  return null
}

const OpenSurface = ({ anchor, title, description, onClose, actions, closeButton, keepFocus, children }: SurfaceProps) => {
  const desktop = useIsDesktop()
  // Open over the page, which `@dialog.open` reads
  useDialogOpen()
  if (anchor?.element && desktop) return <AnchoredAsk anchor={anchor.element} title={title} {...(description !== undefined && { description })} onClose={onClose} actions={actions}>{children}</AnchoredAsk>
  return <ResponsiveDialog title={title} {...(description !== undefined && { description })} open onClose={onClose} actions={actions} {...(closeButton && { closeButton })} {...(keepFocus && { keepFocus })}>{children}</ResponsiveDialog>
}

const FlowDialogs = ({ action, label, danger, scope, led, onCancel, onCalls, onDone }: FlowDialogProps) => {
  const { dialogs = [] } = useAdminMeta()
  const texts = useAppTexts()
  const formId = useId()
  const steps = action.run?.kind === 'flow' ? action.run.steps : []
  const { parts, go } = flowParts(steps)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<FlowAnswers>(led ?? { form: {}, data: {} })
  // The dialogs shown so far, in order, each with what was answered before it opened and what was answered in it, so
  // Back opens one again as it was left, and coming forward again finds the later ones as they were left too
  const [trail, setTrail] = useState<number[]>([0])
  const [entered, setEntered] = useState<Record<number, FlowAnswers>>(() => ({ 0: led ?? { form: {}, data: {} } }))
  const [kept, setKept] = useState<Record<number, Record<string, unknown>>>({})
  const [failure, setFailure] = useState<unknown>()
  const [running, setRunning] = useState(false)
  // The button beside the dialog's own whose calls run, by its place
  const [pressing, setPressing] = useState<number>()
  // What a button beside the dialog's own said once its calls succeeded, in place of a toast
  const [pressed, setPressed] = useState<string>()
  // A more button's refusal as its own red line, and whether a dialog that stays open after its calls ran them
  const [pressFailed, setPressFailed] = useState<string>()
  const [stayed, setStayed] = useState(false)
  // What a confirmed step-up presses again: the button that was refused, the dialog's own or one beside it by its
  // place, pressed as it draws now, with what is answered now
  const refused = useRef<'own' | number>(undefined)
  const [confirmed, setConfirmed] = useState(false)
  const toast = useToast()
  // An Action that asks in a popover drops the dialog from its button; what the dialog holds asks in its own way again
  const anchor = useAskAnchor()
  const mailbox = useActionMailbox(action, failure)
  // A call the server refused for want of a recent strong sign-in: the dialog asks the person to confirm it's them, then calls again
  const stepUp = strongSignInMinutes(failure)
  // Whether the dialog is still open: one closed while its calls ran leaves what is open now alone when they end
  const open = useRef(true)
  // One send at a time: the dialog's button is held while it sends, but a ChoiceButton or Ctrl+Enter submits the form too
  const sending = useRef(false)
  // How far a button's calls got when a strong sign-in stopped one, its own or one beside it by its place: the part of
  // the flow whose calls it was, a later one its button ran past included, and the dialog and answers it was made on.
  // The press of that button after the person confirmed goes on from there, unless the dialog or its answers changed
  // since, which Back and an edited answer do: then its calls run anew from the dialog's own
  const resume = useRef<{ by: 'own' | number; at: RefusedAt; part: number; shown: number; values: string }>(undefined)
  const resumeOf = (by: 'own' | number, values: Readonly<Record<string, unknown>>) => {
    const kept = resume.current
    resume.current = undefined
    return kept?.by === by && kept.shown === index && kept.values === JSON.stringify(values) ? kept : undefined
  }
  const keepResume = (by: 'own' | number, failed: unknown, part: number, values: Readonly<Record<string, unknown>>) => {
    const at = refusedAt(failed)
    resume.current = at && { by, at, part, shown: index, values: JSON.stringify(values) }
  }
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  // How a step's condition reads what came before: the record, the inputs so far and the answers
  const lookupIn = (held: FlowAnswers) => (path: string) => scopeValue({ stack: [], ...(scope && { root: scope.record }), form: held.form, data: held.data }, flowPath(path))
  const part = parts[index]
  const model = dialogs.find((dialog) => dialog.name === part?.dialog && dialog.resource === scope?.model.name)
  // Its title and description, filled from the record and in the reader's language; on no record, from the row of a
  // function read's answer its action sits in, if any, as its body is
  const around = useScopeStack()
  const root = useMemo(() => model && withPropTexts(fillProps(model.tree as LayoutNode, valueScopeOf(scope ? [{ ...scope, root: true }] : around)), texts), [model, scope, around, texts])
  if (!part || !model || !root) throw new Error(`The flow "${action.name}" opens dialog "${part?.dialog}", which /meta did not send for ${scope?.model.name}`)
  const last = index === parts.length - 1
  // A last dialog whose button would run nothing only shows something, such as steps to follow: it has Close alone
  const shows = last && part.calls.length === 0 && !go
  // One its ChoiceButtons answer has no button of its own, Close beside theirs
  const answeredByChoices = (model.tree as LayoutNode).props.button === false
  // A condition draws its button only while it holds, such as while a read found something to choose
  const buttonWhen = typeof (model.tree as LayoutNode).props.button === 'string' ? ((model.tree as LayoutNode).props.button as string) : undefined
  // A condition over its form, such as `NOT @form.valid`, holds its buttons while it holds; its button's words may read
  // the form too, such as `@form.sending`
  const { submitDisabled, submit: words } = (model.tree as LayoutNode).props as Pick<DialogProps, 'submitDisabled' | 'submit'>
  const holdsWhen = submitDisabled === undefined ? {} : { disabledWhen: submitDisabled }
  // One that must not close mid-save holds Cancel while its calls run
  const holdsCancel = (model.tree as LayoutNode).props.holdCancel === true
  // One that stays open once its calls ran shows what they answered, with Close alone
  const stays = (model.tree as LayoutNode).props.stays as boolean | string | undefined

  // A dialog that opens once its reads answered: every FunctionData of its tree has an answer and none still reads
  const waits = (model.tree as LayoutNode).props.opensAfterRead === true
  const readNames = useMemo(() => (waits ? functionReadNames(model.tree as LayoutNode) : []), [waits, model.tree])
  const opened = (form: FlowFormHandle) => !waits || (!form.busy && readNames.every((name) => Object.hasOwn(form.data, name)))

  // A refused answer takes the focus, as the browser's own check moves it to the first field it refuses
  const focusRefused = () => void requestAnimationFrame(() => document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())

  const body = (
    <FlowFormProvider key={index} tree={model.tree as LayoutNode} {...(kept[index] && { given: kept[index] })}>
      {(form) => {
        // A call's error that repeats a secret answer shows discs in its place
        const masked = (failed: unknown) => {
          const secrets = secretInputNames(model.tree as LayoutNode).flatMap((name) => {
            const value = form.values[name]
            return typeof value === 'string' && value !== '' ? [value] : []
          })
          return maskedFailure(failed, secrets)
        }
        const submit = async () => {
          if (sending.current) return
          if (form.busy) return
          refused.current = 'own'
          setFailure(undefined)
          // What a button beside it said, such as a refused test, was about the press before this one
          setPressed(undefined)
          setPressFailed(undefined)
          if (mailbox.blocked) return
          if (!form.check()) return focusRefused()
          // A read's refusal, such as of a file, holds a ChoiceButton's press as it holds the dialog's own button
          if (form.refused) return
          sending.current = true
          setRunning(true)
          form.report('sending')
          const sent = form.values
          const resumed = resumeOf('own', sent)
          // The part whose calls run: this dialog's, or the later one a strong sign-in stopped, from the refused call on
          let runs = resumed?.part ?? index
          const reached = resumed?.at.reached ?? { form: { ...answers.form, ...form.values }, data: { ...answers.data, ...form.data } }
          await onCalls(resumed?.at.rest ?? part.calls, reached, runs === parts.length - 1)
            .then(async (called) => {
              if (runs === parts.length - 1) return { called, at: parts.length }
              // A dialog whose condition fails on what came before is skipped, its calls running with this button; the
              // last one's end the flow, going where its go step says
              let held = called
              let at = runs + 1
              while (at < parts.length && !holdsOn(parts[at]!.when, lookupIn(held))) {
                runs = at
                held = await onCalls(parts[at]!.calls, held, at === parts.length - 1)
                at += 1
              }
              return { called: held, at }
            })
            .then(
            ({ called, at }) => {
              if (!open.current) return
              form.report('sent')
              // A condition over what the calls answered keeps it open only while it holds
              if (at >= parts.length && (stays === true || (typeof stays === 'string' && holdsOn(stays, lookupIn(called))))) {
                // It stays open on what its calls answered, which its children read as @data.<name>, with Close alone
                for (const [name, answer] of Object.entries(called.data)) form.answer(name, answer)
                return setStayed(true)
              }
              if (at >= parts.length) return onDone()
              // A secret went to this button's calls alone: the later steps never hold it
              const next = { ...called, form: withoutSecrets(called.form, new Set(secretInputNames(model.tree as LayoutNode))) }
              setKept((before) => ({ ...before, [index]: withoutSecrets(form.chosen, new Set(secretInputNames(model.tree as LayoutNode))) }))
              setEntered((before) => ({ ...before, [at]: next }))
              setTrail((before) => [...before, at])
              setAnswers(next)
              setIndex(at)
            },
            (failed: unknown) => {
              if (!open.current) return
              keepResume('own', failed, runs, sent)
              // A call that ends the flow in the app's words said so already: the dialog closes on it, and a flow that asks
              // for it reports the failure under it, as any of its failures, however it is shown
              if (failed instanceof FlowEnded) {
                form.report('failed')
                reportFlowFailure(action, masked(failed.failure), lookupIn(answers))
                return onDone()
              }
              const error = masked(failed)
              form.report('failed')
              reportFlowFailure(action, error, lookupIn(answers))
              if (strongSignInMinutes(error) === undefined) form.fail(failureErrors(error))
              setFailure(error)
            },
          ).finally(() => {
            sending.current = false
          })
          setRunning(false)
        }
        // A button beside the dialog's own runs its calls with what the dialog holds, its secrets included, and the dialog stays open
        const press = async (at: number) => {
          if (sending.current || form.busy) return
          const button = part.buttons[at]!
          refused.current = at
          setFailure(undefined)
          setPressed(undefined)
          setPressFailed(undefined)
          // One that sends without the inputs' checks, such as a test, skips them, as a button outside a form would
          if (button.checks !== false && !form.check()) return focusRefused()
          sending.current = true
          setPressing(at)
          // Its run is the form's send too, which `@form.sending`, `@form.sent` and `@form.failed` read
          form.report('sending')
          const sent = form.values
          const resumed = resumeOf(at, sent)?.at
          const reached = resumed?.reached ?? { form: { ...answers.form, ...form.values }, data: { ...answers.data, ...form.data } }
          await onCalls(resumed?.rest ?? button.calls, reached, false).then(
            (called) => {
              if (!open.current) return
              // Its lines read the form, its secrets left out, and what its named calls answered
              const lookup = (path: string) => scopeValue({ stack: [], form: withoutSecrets(reached.form, new Set(secretInputNames(model.tree as LayoutNode))), data: called.data }, path)
              const said = button.refused === undefined ? undefined : lineOf(button.refused, lookup)
              // A call that answered yet refused shows as the dialog's red line, as a failure does
              if (said !== undefined) {
                form.report('failed')
                return setPressFailed(said)
              }
              form.report('sent')
              if (button.ran === undefined) return toast.show({ state: 'success', title: text('done', { label: button.label }) })
              setPressed(lineOf(button.ran, lookup) ?? '')
            },
            (failed: unknown) => {
              if (!open.current) return
              keepResume(at, failed, index, sent)
              const error = masked(failed)
              form.report('failed')
              reportFlowFailure(action, error, lookupIn(answers))
              setFailure(error)
              if (strongSignInMinutes(error) !== undefined) return
              const errors = failureErrors(error)
              if (button.failure !== 'line') return form.fail(errors)
              // As a line of its own: what names an input stays under it, the rest is the server's words in red
              form.fail(errors.filter((entry) => entry.field !== undefined))
              const said = errors.filter((entry) => entry.field === undefined).map((entry) => entry.message).join(' ')
              if (said !== '') setPressFailed(said)
            },
          ).finally(() => {
            sending.current = false
          })
          setPressing(undefined)
        }
        const busy = running || pressing !== undefined
        // Back opens the dialog before it, or the earlier one `backTo` names, as it was left, what was answered here kept
        const backTo = typeof root.props.backTo === 'string' ? root.props.backTo : undefined
        const target = backTo === undefined ? trail.at(-2) : trail.slice(0, -1).findLast((at) => parts[at]!.dialog === backTo)
        const back = () => {
          if (target === undefined) return
          // What a refused call would have gone on from belongs to this dialog, which Back leaves
          resume.current = undefined
          setKept((before) => ({ ...before, [index]: withoutSecrets(form.chosen, new Set(secretInputNames(model.tree as LayoutNode))) }))
          setTrail((before) => before.slice(0, before.indexOf(target) + 1))
          setAnswers(entered[target] ?? { form: {}, data: {} })
          setFailure(undefined)
          setPressed(undefined)
          setPressFailed(undefined)
          setIndex(target)
        }
        const backButton = typeof root.props.back === 'string' && target !== undefined && (
          <Button onClick={back} disabled={busy}>
            {root.props.back}
          </Button>
        )
        const drawButton = (at: number) => {
          const button = part.buttons[at]!
          return <FormButton key={at} loading={pressing === at} fallback={pressing === at && button.sending !== undefined ? button.sending : button.label} {...holdsWhen} held={form.blocked || form.busy || busy || stepUp !== undefined} onClick={() => void press(at)} />
        }
        // Those that sit at its start come before Cancel, the others beside its own button
        const first = part.buttons.flatMap((button, at) => (button.place === 'start' ? [drawButton(at)] : []))
        const buttons = part.buttons.flatMap((button, at) => (button.place === 'start' ? [] : [drawButton(at)]))
        const leading = (first.length > 0 || backButton) && (
          <span className="flex flex-wrap gap-2 sm:mr-auto">
            {backButton}
            {first}
          </span>
        )
        return (
          <AskSurface
            hidden={!opened(form)}
            anchor={anchor}
            title={String(root.props.title)}
            description={typeof root.props.description === 'string' ? root.props.description : undefined}
            // An × in its header, and focus on it as it opens where the dialog says
            {...((root.props.closeButton === true || root.props.initialFocus === 'close') && { closeButton: { focus: root.props.initialFocus === 'close' } })}
            {...(root.props.initialFocus === 'none' && { keepFocus: true })}
            // Esc and a press outside still close it, as the person may leave while it saves, unless it holds itself while its calls run
            onClose={root.props.holdClose === true && busy ? () => undefined : onCancel}
            actions={
              stayed ? (
                <Button onClick={onDone}>{typeof root.props.close === 'string' ? root.props.close : text('close')}</Button>
              ) : shows || answeredByChoices ? (
                <>
                  {leading}
                  <Button onClick={onCancel}>{typeof root.props.close === 'string' ? root.props.close : text('close')}</Button>
                  {buttons}
                </>
              ) : (
              <OwnButtonWhen
                when={buttonWhen}
                without={
                  <>
                    {leading}
                    <Button onClick={onCancel}>{typeof root.props.close === 'string' ? root.props.close : text('close')}</Button>
                    {buttons}
                  </>
                }
              >
                {leading}
                <Button onClick={onCancel} disabled={(holdsCancel || root.props.holdClose === true) && busy}>{anchor?.keep ?? text('cancel')}</Button>
                {buttons}
                <FormButton variant={danger ? 'danger' : 'primary'} type="submit" data-own-submit="" form={formId} loading={running} lines={words} fallback={label} {...holdsWhen} held={form.blocked || form.busy || busy || mailbox.blocked || stepUp !== undefined} />
              </OwnButtonWhen>
              )
            }
          >
            {/* Beside the form, which it is no part of: it has a form of its own for the authenticator's code */}
            {stepUp !== undefined && <ConfirmSignIn minutes={stepUp} purpose="change" onConfirmed={() => setConfirmed(true)} />}
            {confirmed && (
              <SendOnceRead
                busy={form.busy}
                send={() => {
                  setConfirmed(false)
                  void (typeof refused.current === 'number' ? press(refused.current) : submit())
                }}
              />
            )}
            {/* The form checks its answers itself and words what it refuses, under each input */}
            <form
              id={formId}
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                // Stayed open on what its calls answered, it has only Close: Enter in an input sends nothing again
                if (stayed) return
                // Enter in the one input of a dialog sends it only as its own button would, not while that does not draw or is held
                const own = [...event.currentTarget.elements].find((element) => element instanceof HTMLButtonElement && element.hasAttribute('data-own-submit'))
                if (!(event.nativeEvent as SubmitEvent).submitter && (!own || (own as HTMLButtonElement).disabled)) return
                void submit()
              }}
            >
              {/* The mailbox notice words a failure for want of a mailbox, in place of the error list */}
              {!mailbox.explained && <DefaultErrors />}
              {mailbox.notice}
              <PlanReadsProvider tree={model.tree as LayoutNode} plan={model.reads as ReadPlan | undefined}>
                <RenderNode node={model.tree as LayoutNode} at="" />
              </PlanReadsProvider>
              {/* What a more button said, under the inputs, until an answer changes */}
              {pressed !== undefined && (
                <WhileState path="@form.sent">
                  <p role="status" className="text-body text-muted-foreground">
                    {pressed}
                  </p>
                </WhileState>
              )}
              {pressFailed !== undefined && (
                <WhileState path="@form.failed">
                  <p role="alert" className="text-body text-danger-text">
                    {pressFailed}
                  </p>
                </WhileState>
              )}
            </form>
          </AskSurface>
        )
      }}
    </FlowFormProvider>
  )
  // What the calls before it answered, such as a key made once, which it may show as @data.<name>
  const held = (
    <AskAnchorProvider value={undefined}>
      <ReadData answers={answers.data}>{body}</ReadData>
    </AskAnchorProvider>
  )
  return scope ? <RootRecordScope value={scope}>{held}</RootRecordScope> : held
}

// Its children while the form's state `path` holds, such as a more button's line while the form stays as it sent
const WhileState = ({ path, children }: { path: string; children: ReactNode }) => (useStateValues([path])(path) === true ? <>{children}</> : null)

// The names of a dialog's own function reads
const functionReadNames = (tree: LayoutNode) => {
  const names: string[] = []
  walkTree(tree, (node) => {
    if (!node.custom && node.type === 'FunctionData' && typeof node.props.name === 'string') names.push(node.props.name)
  })
  return names
}
