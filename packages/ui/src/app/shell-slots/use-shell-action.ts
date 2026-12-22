import { useContext, useState } from 'react'
import type { ActionModel } from '@protobase/schema'
import { scopeValue, type ValueScope } from '@protobase/layout'
import { flowBody } from '@protobase/schema/internal'
import { useClient } from '../../data/api-provider'
import { useToast } from '../../toasts'
import { useActionOutcome } from '../pages/action-outcome'
import { useReportRun } from '../state/action-runs'
import { FlowEnded, reportedFailure, useFlowEnding, isFlowFailure } from '../dialogs/flow-ended'
import { maskedFailure } from '../pages/action-inputs/secret-mask'
import { flowSecrets } from '../pages/flow-secrets'
import { MetaContext } from '../../data/meta-context'
import { useReloadPage } from '../dialogs/reload-page'
import { reportFlowFailure } from '../dialogs/flow-report'
import { flowParts, holdsOn, type CallStep, type FlowAnswers } from '../dialogs/flow-steps'
import { useFlowGo } from '../dialogs/flow-go'
import { useSwitchOrganization } from '../dialogs/flow-switch'
import { text } from '../pages/messages'
import { readsEnded } from '../pages/reads-ended'
import { useRefreshPage } from '../pages/use-layout-data'
import { StepUpDeclined, useStepUp, withStepUp } from '../step-up-prompt'
import { markRefusedAt } from '../dialogs/refused-calls'
import { strongSignInMinutes } from '../strong-sign-in'

const message = (error: unknown) => (error instanceof Error ? error.message : text('somethingWrong'))

const none: FlowAnswers = { form: {}, data: {} }

/**
 * Runs a flow on no record, the shell's or a page's: the calls before its first dialog as its button is pressed, then
 * each dialog, whose button runs the calls up to the next one, and its go step at the end. Each call's body is filled
 * from the dialogs' answers, what the calls before it answered (`{{@data.<name>.<key>}}`) and, for a page's action
 * placed in an item, that item (`around`). A failure before the first dialog stops the flow and shows as an action's
 * failure does; one in a dialog is the dialog's to show. A flow that ends on neither a call nor a go step says nothing
 * as it ends, as its last dialog only showed something. Its run ends with its calls, as `@action.<name>.running` says;
 * its button stays held until the page read again what they changed.
 */
export const useShellFlow = (action: ActionModel, around: ValueScope = { stack: [] }) => {
  const client = useClient()
  const goFlow = useFlowGo()
  const switchOrganization = useSwitchOrganization()
  const toast = useToast()
  const outcome = useActionOutcome()
  const endOnFailure = useFlowEnding()
  const refreshPage = useRefreshPage()
  // Its dialogs, whose secret answers a failure never repeats; none where no meta is read, such as on the sign-in page
  const dialogs = useContext(MetaContext)?.dialogs ?? []
  const reloadPage = useReloadPage()
  const stepUp = useStepUp()
  const [running, setRunning] = useState(false)
  // How its runs go, which `@action.<name>` reads
  const report = useReportRun()
  // What the calls before the first dialog answered, once that dialog is open
  const [opened, setOpened] = useState<FlowAnswers>()
  if (action.run?.kind !== 'flow') throw new Error(`The shell action "${action.name}" is no flow`)
  const { lead, parts, go } = flowParts(action.run.steps)
  const lastCalls = parts.at(-1)?.calls ?? lead

  // While a call asks the person to confirm it's them, its button gives way to the ask: it neither runs nor holds
  const asking = {
    ...(action.stepUp && { wording: action.stepUp }),
    pause: {
      stop: () => {
        setRunning(false)
        outcome.busy(false)
        report.ended(action.name)
      },
      resume: () => {
        setRunning(true)
        outcome.busy(true)
        report.started(action.name)
      },
    },
  }

  // `outside`: no dialog is open around the calls, so one the server refuses for want of a strong sign-in asks over the page
  const call = async (calls: CallStep[], answers: FlowAnswers, outside = false): Promise<FlowAnswers> => {
    let reached = answers
    for (const [index, step] of calls.entries()) {
      const lookup = (path: string) => scopeValue({ ...around, form: reached.form, data: reached.data }, path)
      // A call whose condition fails on what came before it is skipped
      if ('call' in step && !holdsOn(step.when, lookup)) continue
      if ('switchOrganization' in step) {
        await switchOrganization(flowBody({ id: step.switchOrganization }, lookup).id)
        continue
      }
      const send = () => client.invoke(step.call, { method: 'POST', body: flowBody(step.body, lookup) })
      // A call that says how the flow ends when it fails ends it so, in the app's words
      const answer = await (outside ? withStepUp(stepUp, action.label, send, asking) : send()).catch((error: unknown) => {
        if (error instanceof StepUpDeclined) return Promise.reject(error)
        // In a dialog, which asks the person to confirm it's them, the calls go on from this one once they did
        if (!outside && strongSignInMinutes(error) !== undefined) markRefusedAt(error, { reached, rest: calls.slice(index) })
        // Its notice never repeats a secret its dialogs were given
        return endOnFailure(step, lookup, strongSignInMinutes(error) === undefined ? maskedFailure(error, flowSecrets(action, reached, dialogs)) : error)
      })
      if (step.name !== undefined) reached = { ...reached, data: { ...reached.data, [step.name]: answer } }
    }
    return reached
  }

  // After the last calls: the page reads again what they may have changed, then the flow goes where its go step says,
  // or says it is done when something ran. Gives the page's reading again, which its button waits for
  const end = (answers: FlowAnswers) => {
    report.ran(action.name, answers.data)
    // A flow that ends by loading the page in full has nothing left to read again nor to say
    if (action.reload) {
      reloadPage()
      return
    }
    const reads = lastCalls.length > 0 || lead.length > 0 ? readsEnded(refreshPage()) : undefined
    if (go) goFlow(go, (path) => scopeValue({ ...around, form: answers.form, data: answers.data }, path))
    // An `Action` block that says itself it ran takes the news
    else if (lastCalls.length > 0 && !outcome.ran({ label: action.label, quiet: action.quiet === true, answers }) && action.quiet !== true) toast.show({ state: 'success', title: text('done', { label: action.label }) })
    return reads
  }

  // Someone who closed the step-up chose not to go on; nothing failed
  // An `Action` block that shows its own failure takes it
  const fail = (error: unknown) => {
    if (error instanceof StepUpDeclined) return
    // A flow that stopped midway may have changed what its earlier calls reach: the page reads again, which its button waits for
    const reads = readsEnded(refreshPage())
    // A flow that asks for it reports its failure, however it is then shown
    reportFlowFailure(action, error, (path) => scopeValue({ ...around, form: {}, data: {} }, path))
    report.failed(action.name, reportedFailure(error))
    if (!(error instanceof FlowEnded) && !outcome.failed(error)) toast.show({ state: 'error', title: text('failed', { label: action.label }), description: message(error) })
    return reads
  }

  // The calls before its first dialog, with none open around them, ask the person to confirm it's them over the page when the server wants it
  const run = async () => {
    // Its start and end, which an `ActionGroup` around the button hears too, and the page's `@action.<name>.running`
    setRunning(true)
    outcome.busy(true)
    report.started(action.name)
    // A failure of its ending, such as a go step the app refuses, is its failure too, and the run ends either way
    const ended = await call(lead, none, true)
      // In an object, so the run ends here and not with the reads
      .then((answers) => ({ reads: parts.length > 0 ? setOpened(answers) : end(answers) }))
      .catch((error: unknown) => ({ reads: fail(error) }))
      .finally(() => report.ended(action.name))
    // The button, and an `ActionGroup` around it, wait for the page to show what the calls changed
    await Promise.resolve(ended.reads).finally(() => {
      setRunning(false)
      outcome.busy(false)
    })
  }

  /** Runs a dialog's calls with what was answered; after the last dialog's, ends the flow. A failure it throws keeps the dialog open. */
  const submit = async (calls: CallStep[], answers: FlowAnswers, last: boolean) => {
    report.started(action.name)
    const reached = await call(calls, answers)
      .catch((error: unknown) => {
        // The earlier calls may have changed what the page shows, whatever stopped this one
        if (!(error instanceof StepUpDeclined)) void refreshPage()
        if (isFlowFailure(error)) {
          // `@action.<name>.error` holds the server's words, never a secret the dialog was given
          report.failed(action.name, maskedFailure(reportedFailure(error), flowSecrets(action, answers, dialogs)))
        }
        throw error
      })
      .finally(() => report.ended(action.name))
    if (last) await end(reached)
    return reached
  }

  return { running, run, dialog: opened, close: () => setOpened(undefined), submit, hasDialogs: parts.length > 0 }
}
