import { useId, useState, type ComponentType } from 'react'
import { FormButton } from '../../state/form-button'
import { StateStoresProvider } from '../../state/state-stores'
import { isAnswer, useFormStateStore } from '../../state/form-state-store'
import type { ActionInputModel, ActionModel, JsonValue } from '@protobase/schema'
import { Button } from '../../../primitives/button'
import { ResponsiveDialog } from '../../../primitives/responsive-dialog'
import { Field } from '../../../record-view'
import { isChosen, type Draft } from '../../create/create-values'
import { ErrorBanner } from '../../error-banner'
import { FieldEditor } from '../../field-editor'
import { useAdminMeta } from '../../meta-gate'
import { useActionMailbox } from '../../../mailbox/use-action-mailbox'
import { useProjectUi } from '../project-ui'
import { useDialogOpen } from '../../state/page-state'
import { checklistBoxes } from './checklist-boxes'
import { ChecklistInput } from './checklist-input'
import { SecretInput } from './secret-input'
import { maskedFailure, maskedMessages, secretAnswers } from './secret-mask'
import { answeredValues, inputField, inputHints, refusedAnswers, startingAnswers } from './input-answers'
import { inputErrors } from './input-errors'
import { clearDrafts, keepDraft, withDrafts } from './input-drafts'
import { text } from '../messages'
import { introOf, wordedInputs, type DialogWording } from '../action-wording'

/** What a custom input's component gets, as a field type's editor does: the answer, a way to set it, whether it is refused, and `props`. */
export type ActionInputProps<V = unknown, P = Record<string, JsonValue>> = {
  /** The input, as the action declares it. */
  input: ActionInputModel
  value: V | null
  onChange: (value: V | null) => void
  invalid: boolean
  /** What the input gives in `props`; `{}` without. */
  props: P
}

type InputEditorProps = { input: ActionInputModel; held: unknown; invalid: boolean; onChange: (value: unknown) => void; boxes: string[]; empty?: string }

const InputEditor = ({ input, held, invalid, onChange, boxes, empty }: InputEditorProps) => {
  const { resources, views } = useAdminMeta()
  const { components } = useProjectUi()
  if (input.kind === 'custom') {
    const Custom = components?.[input.component ?? ''] as ComponentType<ActionInputProps> | undefined
    if (!Custom) throw new Error(`Input "${input.name}": the app has no component "${input.component}"`)
    return <Custom input={input} value={held ?? null} onChange={onChange} invalid={invalid} props={input.props ?? {}} />
  }
  if (input.kind === 'checklist') return <ChecklistInput label={input.label} boxes={boxes} ticked={Array.isArray(held) ? (held as string[]) : []} {...(empty !== undefined && { empty })} onChange={onChange} />
  if (input.kind === 'secret') return <SecretInput name={input.name} value={typeof held === 'string' ? held : ''} invalid={invalid} onChange={onChange} />
  const target = input.resource === undefined ? undefined : resources[input.resource]
  return (
    <FieldEditor
      field={inputField(input)}
      hints={inputHints(input)}
      value={isChosen(held) ? held.key : held}
      stored={undefined}
      relationLabel={isChosen(held) ? held.label : undefined}
      relationPicker={target ? { target, view: views[target.name] } : undefined}
      invalid={invalid}
      onChange={onChange}
    />
  )
}

type ActionInputsDialogProps = {
  action: ActionModel & { inputs: ActionInputModel[] }
  label: string
  /** The dialog's title; the label by default. */
  title?: string
  danger?: boolean
  /** The records it runs on, whose `from` fields hold a checklist's boxes. */
  records?: Array<Record<string, unknown>>
  /** The titles of the records, named above the inputs when it runs on several. */
  names?: string[]
  /** What its inputs' drafts are kept under, such as the action and its record; none are kept without it. */
  draftKey?: string
  /** How the block that opened it words it: the line under its title and its inputs' labels, help and empty notes. */
  wording?: DialogWording
  onCancel: () => void
  /** Runs the action with the answers; a failure it throws keeps the dialog open, its messages under their inputs. */
  onSubmit: (values: Record<string, unknown>) => Promise<void>
}

/** The dialog an action with inputs opens: the inputs that show, edited as on the create form, and the action's button. */
export const ActionInputsDialog = ({ action, label, title = label, danger, records = [], names = [], draftKey, wording, onCancel, onSubmit }: ActionInputsDialogProps) => {
  // Open over the page, which `@dialog.open` reads
  useDialogOpen()
  const [draft, setDraft] = useState<Draft>(() => withDrafts(startingAnswers(action.inputs, records), action.inputs, draftKey))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [failure, setFailure] = useState<unknown>()
  const [running, setRunning] = useState(false)
  const formId = useId()
  const [starting] = useState(draft)
  const { shown, values } = answeredValues(action.inputs, draft)
  const mailbox = useActionMailbox(action, failure)
  const boxes = Object.fromEntries(action.inputs.filter((input) => input.kind === 'checklist').map((input) => [input.name, checklistBoxes(input, records)]))

  // What `@form.<state>` reads of its inputs, for its button's words and its submitDisabled
  const stores = useFormStateStore({
    filled: action.inputs.every((input) => input.required !== true || isAnswer(values[input.name])),
    answered: action.inputs.every((input) => isAnswer(values[input.name])),
    has: Object.fromEntries(action.inputs.map((input) => [input.name, isAnswer(values[input.name])])),
    valid: Object.keys(refusedAnswers(action.inputs, values, boxes)).length === 0,
    dirty: JSON.stringify(draft) !== JSON.stringify(starting),
    sending: running,
    failed: failure !== undefined,
    sent: false,
    errors,
  })

  const submit = async () => {
    const refused = refusedAnswers(action.inputs, values, boxes)
    setErrors(refused)
    setFailure(undefined)
    if (Object.keys(refused).length > 0 || mailbox.blocked) return
    setRunning(true)
    // A handler that echoes a secret answer in its failure has it masked before the dialog draws it.
    const secrets = secretAnswers(action.inputs, values)
    await onSubmit(values).then(
      () => clearDrafts(action.inputs, draftKey),
      (error: unknown) => {
        setErrors(maskedMessages(inputErrors(error, action), secrets))
        setFailure(maskedFailure(error, secrets))
      },
    )
    setRunning(false)
  }

  const change = (name: string, value: unknown) => {
    setErrors(({ [name]: _, ...rest }) => rest)
    setDraft((current) => ({ ...current, [name]: value }))
    keepDraft(action.inputs, draftKey, name, value)
  }

  return (
    <StateStoresProvider stores={stores}>
    <ResponsiveDialog
      title={title}
      description={introOf(action, wording)}
      open
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onCancel} {...(wording?.initialFocus === 'cancel' && { 'data-autofocus': '' })}>{text('cancel')}</Button>
          <FormButton variant={danger ? 'danger' : 'primary'} type="submit" form={formId} loading={running} lines={wording?.submit} fallback={label} {...(wording?.submitDisabled !== undefined && { disabledWhen: wording.submitDisabled })} held={mailbox.blocked} />
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {failure !== undefined && Object.keys(errors).length === 0 && !mailbox.explained && <ErrorBanner title={text('failed', { label })} error={failure} />}
        {mailbox.notice}
        {names.length > 1 && <p className="text-sm">{text('forRecords', { records: names.join(', ') })}</p>}
        {wordedInputs(action.inputs, wording)
          .filter((input) => shown.has(input.name))
          .map((input) => (
            <Field key={input.name} label={input.label} labelHidden={input.labelHidden === true} required={input.required} help={input.help} error={errors[input.name]}>
              <InputEditor input={input} held={draft[input.name]} invalid={Boolean(errors[input.name])} onChange={(next) => change(input.name, next)} boxes={boxes[input.name] ?? []} {...(wording?.inputs?.[input.name]?.empty !== undefined && { empty: wording.inputs[input.name]!.empty })} />
            </Field>
          ))}
      </form>
    </ResponsiveDialog>
    </StateStoresProvider>
  )
}
