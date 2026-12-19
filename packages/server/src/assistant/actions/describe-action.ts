import type { ActionModel } from '@protobase/schema'
import { fillAddress, linkTarget, type Locale } from '@protobase/schema/internal'
import { actionKind } from './action-entries'
import type { ActionTarget } from './action-target'
import { flowSchema } from './dialog-schema'
import { describeFlow, dialogText } from './flow-walk'
import { inputsSchema } from './input-schema'

const noInputs = { type: 'object', properties: {}, additionalProperties: false }

/** Where a link action goes from `record`: an address in the app, or a URL that leaves it, which is absent when the record holds none. */
export const linkOf = (action: ActionModel, record: Record<string, unknown>) => {
  const { run } = action
  if (run?.kind !== 'link') return
  if ('to' in run) return { to: fillAddress(run.to, record) }
  const href = linkTarget(run.href, record)
  return href === undefined ? {} : { href }
}

const flowDetail = async (target: ActionTarget, ui: boolean, locale: Locale) => {
  const { action, resource, catalog, read, actions } = target
  if (action.run?.kind !== 'flow') return {}
  const flow = await describeFlow(action.run.steps, resource, catalog, read.record, (fn, query) => actions.call(fn, { method: 'GET', query }))
  const description = flow.dialogs.map(dialogText).filter((part) => part !== '').join('\n\n')
  const titled = flow.dialogs.map((dialog) => ({ ...dialog, ...(typeof dialog.tree.props.title === 'string' && { title: dialog.tree.props.title }) }))
  return {
    ...(description !== '' && { description }),
    input_schema: flowSchema(titled, locale),
    ...(flow.failed.length > 0 && { read_errors: flow.failed.map(({ read: name, answer }) => ({ read: name, error: answer.slug, message: answer.message })) }),
    ...(ui && {
      ui: {
        steps: action.run.steps.map((step) => ('dialog' in step ? { dialog: step.dialog, tree: flow.dialogs.find((dialog) => dialog.name === step.dialog)!.tree } : step)),
        reads: Object.fromEntries(flow.dialogs.map((dialog) => [dialog.name, dialog.data])),
      },
    }),
  }
}

const kindDetail = (target: ActionTarget, ui: boolean, locale: Locale) => {
  const { action, read } = target
  const { run } = action
  if (!run) return { runs: 'browser' }
  if (run.kind === 'link') return { link: linkOf(action, read.record) }
  if (run.kind === 'flow') return flowDetail(target, ui, locale)
  if (run.kind === 'ai') return { writes: run.writes, input_schema: noInputs }
  if (run.kind === 'delete') return { input_schema: noInputs }
  // The server makes every open action a link as it starts (`withOpenLinks`), so a served view has none
  if (run.kind === 'open') throw new Error('An open action is served as a link')
  const inputs = action.inputs ?? []
  if (run.kind === 'create') return { creates: run.resource, sets: Object.keys(run.values), input_schema: inputsSchema(inputs, read.record, locale), ...(ui && inputs.length > 0 && { ui: { inputs } }) }
  return { sets: Object.keys(run.values), input_schema: inputsSchema(inputs, read.record, locale), ...(ui && inputs.length > 0 && { ui: { inputs } }) }
}

/**
 * An action as `get_action` describes it on its record: what it is, whether it applies there, and the JSON Schema of
 * the inputs `run_action` takes, a flow's from its dialogs, filled from the record, its texts in the reader's language;
 * with `ui`, its dialogs' trees as they draw and their reads' answers by dialog, or an update's inputs as declared.
 */
export const describeAction = async (target: ActionTarget, ui: boolean, locale: Locale) => {
  const { action, read } = target
  return {
    name: action.name,
    label: action.label,
    kind: actionKind(action),
    ...(action.confirm !== undefined && { confirm: action.confirm }),
    ...(action.variant === 'danger' && { danger: true }),
    applies: target.refusal === undefined,
    ...(target.refusal !== undefined && { reason: target.refusal }),
    etag: read.etag,
    ...(await kindDetail(target, ui, locale)),
  }
}
