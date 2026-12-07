import { formChoices, scopeValue, type ChoiceInputProps, type FormChoice, type InputProps, type ValueScope } from '@protobase/layout'
import { fillText, valueText, wholePlaceholder } from '@protobase/schema/internal'
import { Input } from '../../../primitives/input'
import { Segmented } from '../../../primitives/segmented'
import { Select } from '../../../primitives/select'
import { Field } from '../../../record-view'
import { useAppTexts } from '../app-texts'
import { propsOf, type BlockProps } from '../blocks/block-props'
import { errorText } from './form-errors'
import { useFormInput } from './flow-form'
import { filledValue, useValueScope } from './form-scope'

// The form inputs of a dialog, drawn as the record form draws its fields: a label, the control, its help, and the
// errors under it in the app's words.

const shown = (value: unknown) => (value === undefined || value === null ? '' : String(value))

// A text prop with its `{{path}}`s filled where the input draws, `@form` and `@data` included
const filledText = (scope: ValueScope, value: unknown) => (typeof value === 'string' ? fillText(value, (path) => valueText(scopeValue(scope, path))) : undefined)

const useInput = (node: BlockProps['node']) => {
  const props = propsOf<InputProps | ChoiceInputProps>(node)
  const scope = useValueScope()
  const texts = useAppTexts()
  const fallback = filledValue(scope, props.defaultValue, wholePlaceholder)
  const input = useFormInput(props.name, { label: props.label as string, required: props.required === true, ...('type' in props && props.type && { type: props.type }), fallback })
  const error = input.errors.map((entry) => errorText(entry, texts)).join(' ') || undefined
  const field = { name: props.name, label: props.label as string, required: props.required === true, help: filledText(scope, props.help), error }
  return { props, scope, input, field }
}

/** An `Input` block: a line of text, an email address or a number. */
export const InputBlock = ({ node, className }: BlockProps) => {
  const { props, input, field } = useInput(node)
  const type = (props as InputProps).type ?? 'text'
  return (
    <div className={className}>
      <Field {...field}>
        <Input type={type === 'number' ? 'text' : type} inputMode={type === 'number' ? 'decimal' : undefined} value={shown(input.value)} invalid={Boolean(field.error)} onChange={(event) => input.choose(event.target.value)} />
      </Field>
    </div>
  )
}

// The choices, filled where the input draws: a list, or the list one slot holds
const useChoices = (props: ChoiceInputProps, scope: ValueScope) => formChoices(filledValue(scope, props.choices, wholePlaceholder))

// The choice of `value`, by its text, so a number chosen by its text stays the choice's own id
const choiceOf = (choices: FormChoice[], value: string) => choices.find((choice) => String(choice.id) === value)

/**
 * A `Select` block: one of its choices. Its value is its form value, else its `value` from a read, which it shows
 * without holding it; a value that is none of the choices is offered first, and the empty choice, named `emptyText`, while
 * the value is empty.
 */
export const SelectBlock = ({ node, className }: BlockProps) => {
  const { props, scope, input, field } = useInput(node)
  const choice = props as ChoiceInputProps
  const choices = useChoices(choice, scope)
  const value = shown(input.value ?? filledValue(scope, choice.value, wholePlaceholder))
  const offered = value === '' || choiceOf(choices, value) ? choices : [{ id: value, name: value }, ...choices]
  const empty = value === '' || choice.emptyText !== undefined
  return (
    <div className={className}>
      <Field {...field}>
        <Select value={value} invalid={Boolean(field.error)} onChange={(event) => input.choose(choiceOf(offered, event.target.value)?.id ?? event.target.value)}>
          {empty && !choiceOf(offered, '') && <option value="">{filledText(scope, choice.emptyText) ?? ''}</option>}
          {offered.map((entry) => (
            <option key={String(entry.id)} value={String(entry.id)}>
              {entry.id === '' && choice.emptyText !== undefined ? filledText(scope, choice.emptyText) : entry.name}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  )
}

/** A `Segmented` block: one of a few choices, side by side. */
export const SegmentedBlock = ({ node, className }: BlockProps) => {
  const { props, scope, input, field } = useInput(node)
  const choices = useChoices(props as ChoiceInputProps, scope)
  return (
    <div className={className}>
      <Field {...field}>
        <Segmented value={shown(input.value)} options={choices.map((entry) => ({ value: String(entry.id), label: entry.name }))} label={field.label} onChange={(next) => input.choose(choiceOf(choices, next)?.id ?? next)} />
      </Field>
    </div>
  )
}
