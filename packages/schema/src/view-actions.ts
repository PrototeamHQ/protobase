import { actionInputErrors, inputs } from './action-inputs'
import { linkActionError } from './address-template'
import { promptError } from './ai-prompt'
import { createValueErrors } from './create-values'
import { flowStepErrors } from './flow-steps'
import { updateSetErrors } from './update-set'
import type { ActionInputModel, ActionModel, AppAddress, FlowStep } from './model'

/**
 * A button's label, icon and question, and the records it applies to: `when`, an AIP-160 condition over the record's own
 * fields such as `status = 'running'`, leaves the button out on a record it does not hold for, or with
 * `otherwise: 'disable'` shows it disabled with `reason`. `confirmWhen`, a condition of the same kind, asks `confirm`
 * only on a record where it holds, such as the approval that decides what it belongs to. `variant: 'danger'` draws it
 * in red.
 * @inline
 */
type ActionOptions = { label: string; icon?: string; confirm?: string; confirmWhen?: string; when?: string; otherwise?: 'hide' | 'disable'; reason?: string; variant?: 'danger' }

/** What is wrong with an action's `when`, `otherwise` and `reason`: a fallback needs a condition, and a disabled button says why. */
export const actionConditionError = (o: Pick<ActionOptions, 'when' | 'otherwise' | 'reason'>) => {
  if (o.when === undefined) return o.otherwise !== undefined || o.reason !== undefined ? '"otherwise" and "reason" need a "when" condition' : undefined
  if (o.when.trim() === '') return '"when" is empty'
  if (o.otherwise === 'disable') return o.reason ? undefined : 'a button disabled by "when" needs a "reason"'
  return o.reason === undefined ? undefined : '"reason" shows only with otherwise: \'disable\''
}

const named = (name: string, o: ActionOptions & { bulk?: boolean }): ActionModel => {
  const error = actionConditionError(o) ?? (o.confirmWhen !== undefined && o.confirm === undefined ? '"confirmWhen" needs the "confirm" it asks' : undefined)
  if (error) throw new Error(`Action "${name}": ${error}`)
  return {
    name,
    label: o.label,
    bulk: o.bulk ?? false,
    ...(o.icon !== undefined && { icon: o.icon }),
    ...(o.confirm !== undefined && { confirm: o.confirm }),
    ...(o.confirmWhen !== undefined && { confirmWhen: o.confirmWhen }),
    ...(o.when !== undefined && { when: o.when }),
    ...(o.otherwise === 'disable' && { otherwise: o.otherwise, reason: o.reason }),
    ...(o.variant !== undefined && { variant: o.variant }),
  }
}

/**
 * `mailbox: true` says the handler sends mail from the person's own mailbox, such as an invoice: its dialog offers to
 * connect one instead of running while none is linked.
 * @inline
 */
type MailboxOption = { mailbox?: boolean }

/** @inline */
type InputsOption = { inputs?: (i: typeof inputs) => ActionInputModel[] }

// The inputs an action asks for, built and checked once for every action that takes them.
const builtInputs = (name: string, option: InputsOption['inputs']) => {
  if (!option) return {}
  const built = option(inputs)
  const errors = actionInputErrors(built)
  if (errors.length > 0) throw new Error(`Action "${name}": ${errors.join('; ')}`)
  return { inputs: built }
}

export const actions = {
  /**
   * An action the app implements: it runs the handler registered under `name`. With `inputs`, such as
   * `(i) => [i.text('reason', { label: 'Reason' })]`, the button first asks for them in a dialog, and the handler gets the
   * answers as `values`. With `bulk`, the list offers it for the selected rows too, asks its inputs once, and runs the handler on each it applies to.
   * With `mailbox: true`, it sends from the person's own mailbox, and its dialog offers to connect one while none is linked.
   */
  action: (name: string, o: ActionOptions & InputsOption & MailboxOption & { bulk?: boolean }): ActionModel => ({
    ...named(name, o),
    ...builtInputs(name, o.inputs),
    ...(o.mailbox && { mailbox: true }),
  }),
  /**
   * Runs `steps` in order on the record, with no code: `{ dialog: '<name>' }` opens the dialog layout of that name
   * (`dialog()` from `@protobase/layout`) and waits for its button, which reads the flow's label; `{ call: '<function>', body }`
   * posts `body` to that API function, its `{{field}}`, `{{@form.<input>}}` and `{{@data.<name>.<key>}}` slots filled.
   * While a call that follows a dialog runs, the dialog stays open and shows the call's errors under the inputs they name.
   * With `mailbox: true`, it sends from the person's own mailbox, and its dialog offers to connect one while none is linked.
   * With `quiet: true`, it ends without the done toast: its dialog closes and the page reads again. With `reload: true`,
   * it ends by loading the page in full once its last call answered, and takes no go step. With `report`, its failure is
   * reported to the app's error tracking too, with `tags` of its own, such as `{ tags: { button: 'open_button' } }`,
   * leaving out the refusals `except` names by slug or status and carrying `contexts`.
   * See [Flows](docs/website/src/content/docs/reference/dialogs.md#flows).
   */
  flow: (name: string, o: ActionOptions & MailboxOption & { steps: FlowStep[]; quiet?: boolean; reload?: boolean; report?: ActionModel['report']; stepUp?: ActionModel['stepUp'] }): ActionModel => {
    const errors = flowStepErrors(o.steps)
    if (errors.length > 0) throw new Error(`Action "${name}": ${errors.join('; ')}`)
    // Loading the page in full is how the flow ends, as a go step is
    if (o.reload && o.steps.some((step) => 'go' in step)) throw new Error(`Action "${name}": reload ends the flow by loading this page in full, and a go step by going elsewhere; keep one, or load the go step's place in full with its own reload: true`)
    return { ...named(name, o), run: { kind: 'flow', steps: structuredClone(o.steps) }, ...(o.mailbox && { mailbox: true }), ...(o.quiet && { quiet: true }), ...(o.reload && { reload: true }), ...(o.report && { report: structuredClone(o.report) }), ...(o.stepUp && { stepUp: structuredClone(o.stepUp) }) }
  },
  /**
   * Sets fields of the record, as one update with its ETag, for example `{ status: 'paid' }`. It is not offered on a
   * record that holds these values already. With `inputs`, the button first asks for them in a dialog, and a `set` value
   * that is exactly `'{{name}}'` is written as that input's answer, with no handler code:
   * `a.update('answer', { label: 'Answer', inputs: (i) => [i.text('answer', { label: 'Answer', multiline: true })], set: { answer: '{{answer}}' } })`.
   * With `bulk`, the list offers it for the selected rows too, asks its inputs once, and updates each it applies to.
   */
  update: (name: string, o: ActionOptions & InputsOption & { set: Record<string, unknown>; bulk?: boolean }): ActionModel => {
    const built = builtInputs(name, o.inputs)
    const errors = updateSetErrors(o.set, built.inputs)
    if (errors.length > 0) throw new Error(`Action "${name}": ${errors.join('; ')}`)
    return { ...named(name, o), ...built, run: { kind: 'update', values: o.set } }
  },
  /**
   * Creates a record of `resource` from this one, as the person who clicks, through that resource's create rules: the
   * server reads the record as them and fills `values`, where `{{field}}` is the record's value and `{{@form.<input>}}`
   * the answer to one of `inputs`, which the button first asks for in a dialog. A value that is one whole slot keeps its
   * type, and is left out when it has none:
   * `a.create('start', { label: 'Start', resource: 'operations', values: { kind: 'vm.start', vm_id: '{{id}}', host_id: '{{host_id}}' } })`.
   * It shows only to someone who may create such a record with every field it sets.
   * With `open: true`, the person goes to the record it made, once made, such as the operation that carries the request out.
   * With `bulk`, the list offers it for the selected rows too, asks its inputs once, and creates one record for each it applies to.
   */
  create: (name: string, o: ActionOptions & InputsOption & { resource: string; values: Record<string, unknown>; open?: boolean; bulk?: boolean }): ActionModel => {
    const built = builtInputs(name, o.inputs)
    const errors = [
      ...(o.resource === '' ? ['it names no resource'] : []),
      ...createValueErrors(o.values, built.inputs),
      ...(o.open && o.bulk ? ['"open" goes to the one record it made, so it does not run in bulk'] : []),
    ]
    if (errors.length > 0) throw new Error(`Action "${name}": ${errors.join('; ')}`)
    return { ...named(name, o), ...built, run: { kind: 'create', resource: o.resource, values: structuredClone(o.values), ...(o.open && { open: true }) } }
  },
  /**
   * Opens the record's `document` (`document()` in the config), such as an invoice's PDF, in the viewer the app has for
   * its media type, as a link to the record's address with `?document=<name>`.
   */
  open: (name: string, o: Omit<ActionOptions, 'confirm'> & { document: string }): ActionModel => {
    const { document, ...rest } = o
    return { ...named(name, rest), run: { kind: 'open', document } }
  },
  /** Deletes the record (soft delete when the resource has one). */
  remove: (name: string, o: ActionOptions): ActionModel => ({ ...named(name, o), run: { kind: 'delete' } }),
  /**
   * Goes `to` an address in the app, such as `{ kind: 'record', resource: 'orders', key: '{{order_id}}' }`, or opens an
   * `href` that leaves it (`https:`, `mailto:`); `{{field}}` is replaced by the record's value. An `https:` or `http:` link
   * opens in a new tab without the referrer. An href that is only `{{field}}`, such as `'{{website}}'`, opens the URL the
   * record holds, and the button shows only when it is an `https:` or `http:` URL; `{{host}}` in the label becomes its host,
   * as in `'View on {{host}}'`. A path in the app is refused as an `href`, so every address in the app is written one way.
   * With `reload: true`, a `to` loads its page in full, as a page whose own code reads its address only as it starts.
   */
  link: (name: string, o: Omit<ActionOptions, 'confirm'> & ({ to: AppAddress; reload?: boolean } | { href: string; reload?: never })): ActionModel => {
    const error = linkActionError(o.label, o)
    if (error) throw new Error(`Action "${name}": ${error}`)
    if ('to' in o) return { ...named(name, o), run: { kind: 'link', to: structuredClone(o.to) }, ...(o.reload && { reload: true }) }
    return { ...named(name, o), run: { kind: 'link', href: o.href } }
  },
  /**
   * Has the model write the `writes` field of the record from `prompt`, `{{field}}` replaced by the record's values, as the
   * user who clicks; see [AI fields and actions](docs/website/src/content/docs/reference/ai.mdx). The prompt may name the
   * field it writes, to rewrite or translate it in place.
   */
  ai: (name: string, o: ActionOptions & { prompt: string; writes: string }): ActionModel => {
    const error = promptError(o.prompt) ?? (o.writes === '' ? 'it writes no field' : undefined)
    if (error) throw new Error(`Action "${name}": ${error}`)
    return { ...named(name, o), run: { kind: 'ai', prompt: o.prompt, writes: o.writes } }
  },
}

/** The builder of a view's named actions, as `.actions((a) => [...])` gives it: `a.update`, `a.flow`, `a.link` and the rest. */
export type ViewActions = typeof actions
