import { useState } from 'react'
import { ApiError } from '@protobase/client'
import type { ActionModel, AppAddress } from '@protobase/schema'
import { actionApplies, actionFor, scopeValue } from '@protobase/layout'
import { fillAddress, flowBody, linkTarget } from '@protobase/schema/internal'
import { useClient, useResourceClient } from '../../data/api-provider'
import { mailboxProblemText } from '../../mailbox/mailbox-problem'
import { useMailboxToastAction } from '../../mailbox/use-mailbox-toast-action'
import { useToast } from '../../toasts'
import { useActionOutcome } from './action-outcome'
import { useReportRun } from '../state/action-runs'
import { FlowEnded, reportedFailure, useFlowEnding, isFlowFailure } from '../dialogs/flow-ended'
import { maskedFailure } from './action-inputs/secret-mask'
import { flowSecrets } from './flow-secrets'
import { useAdminMeta, usePermissions } from '../meta-gate'
import { can } from '../permissions'
import { useAppAddress } from '../use-app-address'
import { openLink } from './action-href'
import { needsRecord } from './action-record'
import type { LayoutRecord } from './record-scope'
import { runEach, type EachVerdict } from './run-each'
import { answersFor } from './action-inputs/checklist-boxes'
import { maskSecrets, secretAnswers } from './action-inputs/secret-mask'
import { useRecordTitle } from '../titles/record-titles'
import { recordKey } from '../../live/model-helpers'
import { useRefreshPage, useRefreshResource } from './use-layout-data'
import { recordPageResources } from './record-page-resources'
import { text } from './messages'
import { flowParts, flowPath, holdsOn, type CallStep, type FlowAnswers } from '../dialogs/flow-steps'
import { useFlowGo } from '../dialogs/flow-go'
import { StepUpDeclined, useStepUp, withStepUp } from '../step-up-prompt'
import { useSwitchOrganization } from '../dialogs/flow-switch'
import { useReloadPage } from '../dialogs/reload-page'
import { reportFlowFailure } from '../dialogs/flow-report'
import { markRefusedAt } from '../dialogs/refused-calls'
import { strongSignInMinutes } from '../strong-sign-in'

/** A record's title, quoted, to name it inside a sentence. */
export const quoted = (title: string) => `“${title}”`

const message = (error: unknown) => mailboxProblemText(error) ?? (error instanceof Error ? error.message : text('somethingWrong'))

/**
 * The named actions of `resource`'s view, ready to run on `scope` (the record they act on): `update`, `delete`, `link`,
 * `flow`, and `create` and `ai`, which the server runs. One whose `when` does not hold for the record is left out, or blocked with its `reason`; an update
 * whose values the record holds already is left out, and so is a link to a URL the record holds while it holds none.
 * `blocked` says why one cannot run; `afterRun` hears about every action that succeeded. One that ran reloads the resource
 * and the lists its record page shows, such as a `RelatedList` of the records the action wrote.
 * `lead` runs a flow's calls before its first dialog, as its button is pressed, and resolves to what they answered.
 * `submit` runs one with the answers to its inputs (an update writes them, a create reads them) and throws its failure, for the dialog to show.
 * `runEach` runs one on each of several records it applies to, as a list's selection does, with the answers to its inputs
 * as each record gets them, and says how that went, naming the records the person may not change; it resolves to its outcome.
 */
export const useActionRunner = (resource: string, scope: LayoutRecord | undefined, afterRun?: (action: ActionModel) => void) => {
  const { views, resources, dialogs = [] } = useAdminMeta()
  const permissions = usePermissions(resource)
  const client = useClient()
  // A flow calls the functions of the API that serves the resource: a source's for one drawn from it.
  const functionClient = useResourceClient(resource)
  const toast = useToast()
  const outcome = useActionOutcome()
  const endOnFailure = useFlowEnding()
  const mailboxAction = useMailboxToastAction()
  const refreshResources = useRefreshResource()
  // A create action's resource reloads too, such as a related list of the records it makes
  const created = (views[resource]?.actions ?? []).flatMap(({ run }) => (run?.kind === 'create' ? [run.resource] : []))
  const refreshPage = useRefreshPage()
  const refresh = () => refreshResources(resource, ...created, ...recordPageResources(views[resource]?.layout ?? []))
  // A flow's calls may change anything its functions reach, so once it ends the whole page is read again
  const refreshAfter = (action: ActionModel) => (action.run?.kind === 'flow' ? Promise.all([refresh(), refreshPage()]) : refresh())
  // A flow that stops midway, a later call failing or its go refused, may have changed what its earlier calls reach
  // The page reads again on its side: the failure goes on at once, so a dialog says it, or asks for a step-up, unheld
  const refreshStopped = async (action: ActionModel, error: unknown) => {
    if (action.run?.kind === 'flow' && !(error instanceof StepUpDeclined)) void refreshAfter(action)
    throw error
  }
  const { go, href } = useAppAddress()
  const goFlow = useFlowGo()
  const reloadPage = useReloadPage()
  const switchOrganization = useSwitchOrganization()
  // A call with no dialog around it asks the person to confirm it's them over the page, when the server wants it
  const stepUp = useStepUp()
  const titleOf = useRecordTitle()
  const [running, setRunning] = useState<string>()
  // How its runs go, which `@action.<name>` reads
  const report = useReportRun()
  // One run of `action`, from its start to its end, whichever way it ends: its button shows it running, an
  // `ActionGroup` around the button hears it, and the page hears it start and end by the action's own name
  const during = <T>(action: ActionModel, work: () => Promise<T>) => {
    setRunning(action.name)
    outcome.busy(true)
    report.started(action.name)
    return work().finally(() => {
      setRunning(undefined)
      outcome.busy(false)
      report.ended(action.name)
    })
  }
  // An update shows only while it would change the record, a link to a URL the record holds only while it holds one, its label naming the URL's host
  const actions = (views[resource]?.actions ?? []).flatMap((action) => actionFor(action, scope?.record, resources, scope?.permissions?.actions) ?? [])

  // Why `action` cannot run on `on`, the record it would act on.
  const blockedOn = (action: ActionModel, on: LayoutRecord | undefined) => {
    const kind = action.run?.kind
    if (needsRecord(action) && !on) return text('needsRecord')
    if (!actionApplies(action, on?.record)) return action.reason ?? text('doesNotApply')
    if ((kind === 'update' || kind === 'ai') && (!can(permissions, 'update') || on?.permissions?.update === false)) return text('cannotChange')
    if (action.run?.kind === 'ai' && on?.permissions?.fields?.[action.run.writes] === 'read') return text('cannotChange')
    if (kind === 'delete' && (!can(permissions, 'delete') || on?.permissions?.delete === false)) return text('cannotDelete')
    const missing = action.run?.kind === 'flow' ? flowParts(action.run.steps).parts.find(({ dialog }) => !dialogs.some((entry) => entry.name === dialog && entry.resource === resource)) : undefined
    if (missing) return text('noDialog', { name: missing.dialog })
    return undefined
  }
  const blocked = (action: ActionModel) => blockedOn(action, scope)

  // Whether the person may change this record, though they may change others of the resource: its own permissions say no.
  const refusedOn = (action: ActionModel, on: LayoutRecord) => {
    const { run } = action
    const kind = run?.kind
    if (kind === 'update' || kind === 'ai') return can(permissions, 'update') && (on.permissions?.update === false || (run?.kind === 'ai' && on.permissions?.fields?.[run.writes] === 'read'))
    if (kind === 'delete') return can(permissions, 'delete') && on.permissions?.delete === false
    return false
  }

  // While a call asks the person to confirm it's them, its button gives way to the ask: it neither runs nor holds
  const askingWay = (action: ActionModel) => ({
    ...(action.stepUp && { wording: action.stepUp }),
    pause: {
      stop: () => {
        setRunning(undefined)
        outcome.busy(false)
        report.ended(action.name)
      },
      resume: () => {
        setRunning(action.name)
        outcome.busy(true)
        report.started(action.name)
      },
    },
  })

  const flowScope = (on: LayoutRecord | undefined, answers: FlowAnswers) => ({ stack: [], ...(on && { root: on.record }), form: answers.form, data: answers.data })

  // Posts each call of a flow in turn, its body filled from the record, the dialogs' answers and the named calls' answers
  // before it; a failure stops it. `outside`: no dialog is open around the calls, so one the server refuses for want of a
  // strong sign-in asks over the page, then is sent again.
  const callFlow = async (action: ActionModel, calls: CallStep[], on: LayoutRecord | undefined, answers: FlowAnswers, outside = false): Promise<FlowAnswers> => {
    let reached = answers
    for (const [index, step] of calls.entries()) {
      const scope = flowScope(on, reached)
      // A call whose condition fails on the record and what came before it is skipped
      if ('call' in step && !holdsOn(step.when, (path) => scopeValue(scope, flowPath(path)))) continue
      if ('switchOrganization' in step) {
        await switchOrganization(flowBody({ id: step.switchOrganization }, (path) => scopeValue(scope, path)).id)
        continue
      }
      const send = () => functionClient.invoke(step.call, { method: 'POST', body: flowBody(step.body, (path) => scopeValue(scope, path)) })
      // A call that says how the flow ends when it fails ends it so, in the app's words
      const answer = await (outside ? withStepUp(stepUp, action.label, send, askingWay(action)) : send()).catch((error: unknown) => {
        if (error instanceof StepUpDeclined) return Promise.reject(error)
        // In a dialog, which asks the person to confirm it's them, the calls go on from this one once they did
        if (!outside && strongSignInMinutes(error) !== undefined) markRefusedAt(error, { reached, rest: calls.slice(index) })
        // Its notice never repeats a secret its dialogs were given; a refusal for want of a strong sign-in keeps the
        // error it marked, which repeats none
        const shown = strongSignInMinutes(error) === undefined ? maskedFailure(error, flowSecrets(action, reached, dialogs)) : error
        return endOnFailure(step, (path) => scopeValue(scope, path), shown)
      })
      if (step.name !== undefined) reached = { ...reached, data: { ...reached.data, [step.name]: answer } }
    }
    return reached
  }

  // Runs a flow's calls from `calls` on, then its go step when `last` holds it.
  const callThenGo = async (action: ActionModel, calls: CallStep[], on: LayoutRecord | undefined, answers: FlowAnswers, last: boolean, outside = false) => {
    const reached = await callFlow(action, calls, on, answers, outside)
    const ending = action.run?.kind === 'flow' && last ? flowParts(action.run.steps).go : undefined
    if (ending) goFlow(ending, (path) => scopeValue(flowScope(on, reached), path))
    return reached
  }

  // Runs the action on `on`, without telling the user how it went; resolves to the record a create action made, when it
  // opens it, and to what a flow's named calls answered.
  const execute = async (action: ActionModel, on: LayoutRecord | undefined, values?: Record<string, unknown>): Promise<{ made?: AppAddress; answers?: FlowAnswers }> => {
    const { run } = action
    if (run?.kind === 'link') {
      // One that loads its page in full leaves the app for it, as a plain link would
      if ('to' in run && action.reload === true) window.location.assign(href(fillAddress(run.to, on?.record)))
      else if ('to' in run) go(fillAddress(run.to, on?.record))
      else openLink(linkTarget(run.href, on?.record))
      return {}
    }
    if (run?.kind === 'update') await client.updateFrom(resource, on!.key, action.name, values ?? {}, on!.etag ?? '*')
    else if (run?.kind === 'delete') await client.remove(resource, on!.key, { etag: on!.etag })
    else if (run?.kind === 'create') {
      const created = await client.createFrom(resource, on!.key, action.name, values)
      const model = resources[run.resource]
      if (run.open && model) return { made: { kind: 'record', resource: run.resource, key: recordKey(model, created.record) } }
    }
    else if (run?.kind === 'ai') await client.generate(resource, on!.key, action.name)
    else if (run?.kind === 'flow') return { answers: await callThenGo(action, flowParts(run.steps).lead, on, { form: {}, data: {} }, true, true) }
    return {}
  }

  // A create action that opens what it made goes there once the toast says it is done.
  const perform = async (action: ActionModel, on: LayoutRecord | undefined, values?: Record<string, unknown>) => {
    const { made, answers } = await execute(action, on, values)
    if (action.run?.kind === 'link') return
    // A flow that ends by loading the page in full has nothing left to read again nor to say
    if (action.reload) return reloadPage()
    await refreshAfter(action)
    // An `Action` block that says itself it ran takes the news
    report.ran(action.name, answers?.data)
    if (!outcome.ran({ label: action.label, quiet: action.quiet === true, ...(answers && { answers }) }) && action.quiet !== true) toast.show({ state: 'success', title: text('done', { label: action.label }) })
    afterRun?.(action)
    if (made) go(made)
  }

  const reportOn = (action: ActionModel, error: unknown, on: LayoutRecord | undefined) => reportFlowFailure(action, error, (path) => scopeValue(flowScope(on, { form: {}, data: {} }), flowPath(path)))

  // A failure for want of a mailbox offers to connect one.
  const fail = (action: ActionModel, error: unknown, on = scope) => {
    // A flow that asks for it reports its failure, however it is then shown, its contexts read from the record it ran on
    reportOn(action, error, on)
    // Someone who closed the step-up chose not to go on; nothing failed
    if (error instanceof StepUpDeclined) return
    report.failed(action.name, reportedFailure(error))
    // A flow a failed call ended has said so in the app's words
    if (error instanceof FlowEnded) return
    // An `Action` block that shows its own failure takes it
    if (outcome.failed(error)) return
    const connect = mailboxAction(error)
    toast.show({ state: 'error', title: text('failed', { label: action.label }), description: message(error), ...(connect && { action: connect }) })
  }

  // `on` is another record than the scope's, such as a list's row.
  const run = async (action: ActionModel, on = scope) => {
    if (blockedOn(action, on)) return
    await during(action, () =>
      perform(action, on)
        .catch((error: unknown) => refreshStopped(action, error))
        .catch((error: unknown) => fail(action, error, on)),
    )
  }

  // A flow's calls before its first dialog run as its button is pressed, before that dialog opens; a failure shows as a
  // plain action's does and stops the flow. Resolves to what they answered, which the dialogs go on from, or to nothing
  // when the dialog may not open.
  const lead = async (action: ActionModel): Promise<FlowAnswers | undefined> => {
    const none: FlowAnswers = { form: {}, data: {} }
    if (action.run?.kind !== 'flow') return none
    const { lead: calls, parts } = flowParts(action.run.steps)
    if (parts.length === 0 || calls.length === 0) return none
    if (blocked(action)) return
    return during(action, () =>
      callFlow(action, calls, scope, none, true).then(
        (reached) => refresh().then(() => reached),
        (error: unknown) =>
          refreshStopped(action, error).catch((stopped: unknown) => {
            fail(action, stopped)
            return undefined
          }),
      ),
    )
  }

  // An action with inputs runs from its dialog, which shows a failure under the inputs it is about instead of a toast.
  const submit = async (action: ActionModel, values: Record<string, unknown>) => {
    if (blocked(action)) return
    // The dialog shows the failure; the page hears it too, but not a step-up it asks for or the person closed
    await during(action, () =>
      perform(action, scope, answersFor(action.inputs ?? [], values, scope?.record)).catch((error: unknown) => {
        if (isFlowFailure(error)) report.failed(action.name, reportedFailure(error))
        throw error
      }),
    )
  }

  // A flow's dialog runs the calls of its button, resolving to the answers with its named calls'; after its last, the flow
  // goes where its go step says and ends as any action does. A failure is the dialog's to show.
  // A flow that started finishes, though its own leading call may have ended its `when`; the API refuses what the person may no longer do.
  const submitFlow = async (action: ActionModel, calls: CallStep[], answers: FlowAnswers, last: boolean) => {
    // The dialog shows the failure; the page hears it too, but not a step-up it asks for or the person closed
    const reached = await during(action, () =>
      callThenGo(action, calls, scope, answers, last)
        .catch((error: unknown) => refreshStopped(action, error))
        .catch((error: unknown) => {
          // `@action.<name>.error` never holds a secret the dialog was given; the dialog masks what it shows itself
          if (isFlowFailure(error)) report.failed(action.name, maskedFailure(reportedFailure(error), flowSecrets(action, answers, dialogs)))
          throw error
        }),
    )
    if (!last) return reached
    if (action.reload) {
      reloadPage()
      return reached
    }
    await refreshAfter(action)
    // An `Action` block that says itself it ran takes the news
    report.ran(action.name, reached.data)
    if (!outcome.ran({ label: action.label, quiet: action.quiet === true, answers: reached }) && action.quiet !== true) toast.show({ state: 'success', title: text('done', { label: action.label }) })
    afterRun?.(action)
    return reached
  }

  /** Whether `action` shows and can run on `on`. */
  const appliesOn = (action: ActionModel, on: LayoutRecord) => actionFor(action, on.record, resources, on.permissions?.actions) !== undefined && !blockedOn(action, on)

  /** What a run over several records does with `on`: runs on it, refuses it as one the person may not change, or skips it. */
  const verdictOn = (action: ActionModel, on: LayoutRecord): EachVerdict => {
    if (appliesOn(action, on)) return 'run'
    const shows = actionFor(action, on.record, resources, on.permissions?.actions) !== undefined && actionApplies(action, on.record)
    return shows && refusedOn(action, on) ? 'refuse' : 'skip'
  }

  // A failure on one record leaves the others to run; the toast counts them, with the first failure's message, its secret answers masked, and
  // the records the caller left out already as not applying (`skipped`), and names those the person may not change,
  // refused here or by the API.
  const runOnEach = async (action: ActionModel, records: LayoutRecord[], skipped = 0, values?: Record<string, unknown>) => {
    const answers = (on: LayoutRecord) => (values ? answersFor(action.inputs ?? [], values, on.record) : undefined)
    const refusal = (error: unknown) => {
      const failure = reportedFailure(error)
      return failure instanceof ApiError && failure.status === 403
    }
    const outcome = await during(action, () =>
      runEach(records, (on) => verdictOn(action, on), async (on) => {
        await execute(action, on, answers(on)).catch((error: unknown) => {
          if (!refusal(error)) reportOn(action, maskedFailure(reportedFailure(error), secretAnswers(action.inputs ?? [], values ?? {})), on)
          throw error
        })
      }, refusal),
    )
    await refresh()
    const refused = outcome.refused.map((on) => quoted(titleOf(on.model, views[resource], on.record, on.key)))
    const title = text('doneOn', { label: action.label, done: outcome.done, skipped: outcome.skipped + skipped, failed: outcome.failed, refused: refused.length })
    const description = [refused.length > 0 && text('refusedOn', { records: refused.join(', '), count: refused.length }), outcome.failed > 0 && maskSecrets(message(reportedFailure(outcome.error)), secretAnswers(action.inputs ?? [], values ?? {}))].filter(Boolean).join(' ')
    const failed = outcome.failed > 0 || refused.length > 0
    // The page hears how the run over them went, with the toast's words, its secret answers masked
    if (failed) report.failed(action.name, description)
    else if (outcome.done > 0) report.ran(action.name)
    toast.show({ state: failed ? 'error' : 'success', title, ...(description && { description }) })
    if (outcome.done > 0) afterRun?.(action)
    return outcome
  }

  return { actions, blocked, blockedOn, appliesOn, verdictOn, running, run, lead, submit, submitFlow, runEach: runOnEach }
}

/** One named action of `resource`'s view, for a button; `afterRun` hears when it succeeded. */
export const useRunAction = (resource: string, name: string, scope: LayoutRecord | undefined, afterRun?: (action: ActionModel) => void) => {
  const runner = useActionRunner(resource, scope, afterRun)
  const action = runner.actions.find((entry) => entry.name === name)
  return {
    action,
    /** The record it acts on, when it acts on one. */
    record: scope?.record,
    blocked: action ? runner.blocked(action) : text('noAction', { name }),
    running: runner.running === name,
    run: () => (action ? runner.run(action) : Promise.resolve()),
    /** Runs a flow's calls before its first dialog, resolving to what they answered, or to nothing when the dialog may not open. */
    lead: () => (action ? runner.lead(action) : Promise.resolve(undefined)),
    submit: (values: Record<string, unknown>) => (action ? runner.submit(action, values) : Promise.resolve()),
    /** Runs a dialog's calls of the flow `started`, which goes on though the record may no longer show its button. */
    submitFlow: (started: ActionModel, calls: CallStep[], answers: FlowAnswers, last: boolean) => runner.submitFlow(started, calls, answers, last),
  }
}
