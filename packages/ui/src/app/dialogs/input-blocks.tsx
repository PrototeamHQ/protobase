import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { validationErrors } from './form-validation'
import { PickerCombobox, usePickerSearch } from '../picker/picker-combobox'
import { cn } from '../../lib/cn'
import { useDensity } from '../../primitives/density'
import { formChoices, functionChoicesOf, lineOf, scopeValue, type RecordInputProps, type ChecklistProps, type ChoiceInputProps, type FormChoice, type FunctionChoices, type InputProps, type TypedConfirmProps, type ValueScope } from '@protobase/layout'
import { fillText, valueText, wholePlaceholder } from '@protobase/schema/internal'
import { ChecklistOptions } from '../../checklist/checklist-options'
import { checklistSelection } from '../../checklist/selection'
import { ChecklistInput } from '../pages/action-inputs/checklist-input'
import { SecretInput, SecretLinesInput } from '../pages/action-inputs/secret-input'
import { Input } from '../../primitives/input'
import { Textarea } from '../../primitives/textarea'
import { Segmented } from '../../primitives/segmented'
import { Select } from '../../primitives/select'
import { Carousel } from '../../carousel/carousel'
import { Choices } from '../../primitives/choices'
import { Field } from '../../record-view'
import { useAppTexts } from '../pages/app-texts'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { errorText } from './form-errors'
import { useFlowForm, useFormInput } from './flow-form'
import { isAnswer } from '../state/form-state-store'
import { holdsOn } from './flow-steps'
import { filledValue, useValueScope } from './form-scope'
import { useFunctionChoices, usePagedFunctionChoices } from './function-choices'
import { Button } from '../../primitives/button'
import { WithScan } from '../../scan/with-scan'
import { RecordPicker } from '../record-picker'
import { keyValue } from '../create/create-values'
import { useAdminMeta } from '../meta-gate'
import { text } from './messages'

// The form inputs of a dialog, drawn as the record form draws its fields: a label, the control, its help, and the
// errors under it in the app's words.

const shown = (value: unknown) => (value === undefined || value === null ? '' : String(value))

// A text prop with its `{{path}}`s filled where the input draws, `@form` and `@data` included
const filledText = (scope: ValueScope, value: unknown) => (typeof value === 'string' ? fillText(value, (path) => valueText(scopeValue(scope, path))) : undefined)

type Rules = { matches?: string; every?: Array<string | number>; pattern?: string; patternText?: string; minLength?: number; minLengthText?: string; requiredText?: string; emailText?: string; patterns?: Array<{ match: string; text: string }>; checkAs?: 'trimmed-lowercase'; unchanged?: unknown }

const useInput = (node: BlockProps['node'], rules: (scope: ValueScope) => Rules = () => ({})) => {
  const props = propsOf<InputProps | ChoiceInputProps | TypedConfirmProps | ChecklistProps | RecordInputProps>(node)
  // The browser's own checks say their words as an alert, as its bubble is read, and hold no button
  const native = 'browserChecks' in props && props.browserChecks === true
  // The state its props name, such as `@form.myself` in its value's lines, draws it again when that changes
  const scope = useValueScope(props)
  const texts = useAppTexts()
  const box = 'type' in props && props.type === 'checkbox'
  // A box to tick that names no default starts unticked, so the form sends false rather than nothing
  const fallback = filledValue(scope, 'defaultValue' in props ? props.defaultValue : undefined, wholePlaceholder) ?? (box ? false : undefined)
  const rule = { label: typeof props.label === 'string' ? props.label : '', required: props.required === true, ...('type' in props && props.type && props.type !== 'secret' && props.type !== 'secret-multiline' && props.type !== 'password' && props.type !== 'multiline' && props.type !== 'checkbox' && { type: props.type }), ...rules(scope), fallback }
  const input = useFormInput(props.name, { ...rule, ...('takesRefusal' in props && props.takesRefusal === true && { takesRefusal: true as const }), ...(native && { native: true as const }) })
  // A live input says its first problem as it is typed, in place of its help, an empty answer's too
  // A refusal the form keeps comes first, and an answer left as it started keeps the help, as it says nothing wrong
  // A refusal it takes comes first of all, in its help's place, and holds the live problem back, as it marks nothing invalid
  const refusal = input.refused.map((entry) => (entry.failure instanceof Error ? entry.failure.message : errorText(entry, texts))).join(' ') || undefined
  const first = 'live' in props && props.live === true && input.errors.length === 0 && refusal === undefined ? validationErrors(new Map([[props.name, rule]]), { [props.name]: input.value })[0] : undefined
  const live = first && first.code !== 'unchanged' ? first.message : undefined
  const error = input.errors.map((entry) => errorText(entry, texts)).join(' ') || undefined
  // Its help, or the first of its help's lines that holds, such as one once it holds a value
  const help = live ?? (Array.isArray(props.help) ? lineOf(props.help, (path) => scopeValue(scope, path)) : filledText(scope, props.help))
  const field = { name: props.name, label: filledText(scope, props.label) ?? '', required: props.required === true, help, ...(refusal !== undefined && { refusal }), error, ...(native && { errorAlert: true }), ...(props.label === false && { labelHidden: true }), ...(props.label !== false && props.labelHidden === true && { labelHidden: true, labelForReaders: true }) }
  return { props, scope, input, field }
}

// How each type of `Input` is typed: a number on a pad with a decimal key, a date as text, `YYYY-MM-DD`, as a date field's editor takes it
const controls = {
  text: { type: 'text' },
  email: { type: 'email' },
  number: { type: 'text', inputMode: 'decimal' },
  date: { type: 'text', autoComplete: 'off' },
} as const

/**
 * An `Input` block: a line of text, several lines, an email address, a number, a date, a box to tick, or a secret of one line or
 * several, masked and never offered to save; its `placeholder` in the empty box, and with `trim` no spaces at its ends.
 */
export const InputBlock = ({ node, className }: BlockProps) => {
  const { pattern, patternText, changed, minLength, spin, browserChecks, required, type: kind, patterns, checkAs, requiredText } = propsOf<InputProps>(node)
  // What the browser says of an answer too short for `minLength`, and with `browserChecks` of one left out or no email
  // address, in its own words as it says them, read as it draws and as it changes
  const [tooShort, setTooShort] = useState<string>()
  const [missing, setMissing] = useState<string>()
  const [mismatch, setMismatch] = useState<string>()
  const native = browserChecks === true
  const heard = (box: HTMLInputElement | HTMLTextAreaElement | null) => {
    if (!box) return
    if (minLength !== undefined) setTooShort(box.validity.tooShort ? box.validationMessage : undefined)
    if (!native) return
    setMissing(box.validity.valueMissing ? box.validationMessage : undefined)
    setMismatch(box.validity.typeMismatch ? box.validationMessage : undefined)
  }
  const checked = native ? { ...(required === true && { required: true }), ...(kind === 'email' && { type: 'email' as const }) } : {}
  // A rename that must change its name is refused while it is the name it started from
  const { props, scope, input, field } = useInput(node, (inner) => ({
    ...(pattern !== undefined && { pattern }),
    ...(patternText !== undefined && { patternText }),
    ...(minLength !== undefined && { minLength }),
    ...(patterns !== undefined && { patterns }),
    ...(requiredText !== undefined && { requiredText }),
    ...(checkAs !== undefined && { checkAs }),
    ...(tooShort !== undefined && { minLengthText: tooShort }),
    ...(missing !== undefined && { requiredText: missing }),
    ...(mismatch !== undefined && { emailText: mismatch }),
    ...(changed === true && { unchanged: filledValue(inner, propsOf<InputProps>(node).defaultValue, wholePlaceholder) ?? '' }),
  }))
  const { type = 'text', scan, placeholder, suffix, trim, disabled, value, transform, look, autoComplete = 'new-password' } = props as InputProps
  const hint = filledText(scope, placeholder)
  const after = filledText(scope, suffix)
  const typed = (value: string) => {
    const cased = transform === 'lowercase' ? value.toLowerCase() : transform === 'uppercase' ? value.toUpperCase() : value
    input.choose(trim === true ? cased.trim() : cased)
  }
  // While one of its value's lines holds it shows and sends that value, greyed; what was typed comes back after
  const heldValue = value === undefined ? undefined : lineOf(value, (path) => scopeValue(scope, path))
  const holds = heldValue !== undefined || (disabled !== undefined && holdsOn(disabled, (path) => scopeValue(scope, path)))
  const hold = useRef(input.hold)
  hold.current = input.hold
  const holding = heldValue !== undefined
  // The form holds the value over what was typed, which is the answer again once it no longer does, or the input goes
  useEffect(() => (holding ? hold.current(heldValue) : undefined), [holding, heldValue])
  // As a card, the box, its label and its help sit in one bordered label, so a press anywhere on it ticks the box
  if (type === 'checkbox' && look === 'card') {
    return (
      <div className={className}>
        <label className={cn('flex items-start gap-3 rounded-lg border bg-background p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary', holds ? 'cursor-default opacity-60' : 'cursor-pointer hover:bg-surface has-[:checked]:border-primary')}>
          <input type="checkbox" name={props.name} className="mt-1 size-4 shrink-0 accent-primary" checked={input.value === true} disabled={holds} aria-invalid={Boolean(field.error) || undefined} onChange={(event) => input.choose(event.target.checked)} />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{field.label}</span>
            {field.help !== undefined && <span className="mt-0.5 block text-muted-foreground">{field.help}</span>}
          </span>
        </label>
        {field.error !== undefined && <p className="mt-1.5 text-danger">{field.error}</p>}
      </div>
    )
  }
  // A box to tick holds true or false, its label beside it rather than over it
  if (type === 'checkbox') {
    return (
      <div className={className}>
        <div className="flex flex-col gap-1">
          <label className="flex items-start gap-2 font-medium">
            <input type="checkbox" name={props.name} className="mt-1 size-4 shrink-0" checked={input.value === true} disabled={holds} aria-invalid={Boolean(field.error) || undefined} onChange={(event) => input.choose(event.target.checked)} />
            <span>{field.label}</span>
          </label>
          {field.help !== undefined && <p className="text-muted-foreground">{field.help}</p>}
          {field.error !== undefined && <p className="text-danger">{field.error}</p>}
        </div>
      </div>
    )
  }
  return (
    <div className={className}>
      <Field {...field}>
        {type === 'password' ? (
          // The browser's own password field, which a screen reader announces and its password manager saves
          <Input type="password" autoComplete={autoComplete} spellCheck={false} value={shown(input.value)} disabled={holds} invalid={Boolean(field.error)} {...(hint !== undefined && { placeholder: hint })} onChange={(event) => input.choose(event.target.value)} />
        ) : type === 'secret' ? (
          <SecretInput name={props.name} value={shown(input.value)} invalid={Boolean(field.error)} onChange={input.choose} />
        ) : type === 'secret-multiline' ? (
          <SecretLinesInput name={props.name} value={shown(input.value)} invalid={Boolean(field.error)} onChange={input.choose} />
        ) : (
          <WithScan on={scan === true} lines={type === 'multiline'} value={input.value} disabled={holds} onScan={typed}>
            {type === 'multiline' ? (
              <Textarea ref={heard} value={shown(heldValue ?? input.value)} disabled={holds} invalid={Boolean(field.error)} {...checked} {...(minLength !== undefined && { minLength })} {...(hint !== undefined && { placeholder: hint })} onChange={(event) => {
                heard(event.target)
                typed(event.target.value)
              }} aria-keyshortcuts="Control+Enter Meta+Enter" onKeyDown={sendOnShortcut} />
            ) : (
              <Input ref={heard} {...(type === 'number' && spin === true ? { type: 'number' } : controls[type])} {...checked} value={shown(heldValue ?? input.value)} disabled={holds} invalid={Boolean(field.error)} {...(minLength !== undefined && { minLength })} {...(hint !== undefined && { placeholder: hint })} {...(after !== undefined && { trailing: <span className="shrink-0 text-muted-foreground">{after}</span> })} onChange={(event) => {
                  heard(event.target)
                  typed(event.target.value)
                }} />
            )}
          </WithScan>
        )}
      </Field>
    </div>
  )
}

// Ctrl or Cmd with Enter in a box of several lines presses the form's own button, the one it sends with, never a
// ChoiceButton's choice, and sends nothing while that button is held or where the form has none; Enter alone starts a line
const sendOnShortcut = (event: KeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
  const form = event.currentTarget.form
  if (!form) return
  event.preventDefault()
  const button = [...form.elements].find((element): element is HTMLButtonElement => element instanceof HTMLButtonElement && element.hasAttribute('data-own-submit'))
  if (button && !button.disabled) button.click()
}

const isFunctionChoices = (choices: ChoiceInputProps['choices']): choices is FunctionChoices => typeof choices === 'object' && !Array.isArray(choices)

// The choices, filled where the input draws: a list, or the list one slot holds
const fixedChoices = (choices: ChoiceInputProps['choices'], scope: ValueScope) => (isFunctionChoices(choices) ? [] : formChoices(filledValue(scope, choices, wholePlaceholder)))


// An answer from the page's address is text until the choices are known: it then becomes its choice's own id, such as a
// number. Until its first choices are read it holds the form's button, so none is sent as text meanwhile.
const useOwnIds = (input: ReturnType<typeof useFormInput>, choices: readonly FormChoice[], reading = false, covered = false) => {
  const own = (value: unknown) => choices.find((choice) => String(choice.id) === String(value))?.id ?? value
  // A saved covering choice includes every box shown, including those just read on a new page.
  const value = covered ? choices.map((choice) => choice.id) : Array.isArray(input.value) ? input.value.map(own) : own(input.value)
  const differs = (input.chosen || covered) && JSON.stringify(value) !== JSON.stringify(input.value)
  const choose = useRef(input.choose)
  choose.current = input.choose
  useEffect(() => {
    if (differs) choose.current(value)
  }, [differs, JSON.stringify(value)])
  const hold = useFlowForm()?.reading
  const id = useId()
  const holds = differs || (reading && input.chosen && isAnswer(input.value))
  useLayoutEffect(() => {
    hold?.(`ids:${id}`, holds)
    return () => hold?.(`ids:${id}`, false)
  }, [hold, id, holds])
}

// The choice of `value`, by its text, so a number chosen by its text stays the choice's own id
const choiceOf = (choices: FormChoice[], value: string) => choices.find((choice) => String(choice.id) === value)

// A card's pictures, each named by its choice and its place, so a reader of the screen hears which one is in view
const ChoicePictures = ({ name, images }: { name: string; images: readonly string[] }) => (
  <Carousel label={name} images={images.map((src, at) => ({ src, alt: images.length === 1 ? name : text('pictureOf', { name, number: at + 1, count: images.length }) }))} className="aspect-video rounded-md border bg-surface" />
)

/**
 * A `Select` block: one of its choices. Its value is its form value, else its `value` from a read, which it shows
 * without holding it; a value that is none of the choices is offered first, and the empty choice, named `emptyText`, while
 * the value is empty. Choices with a `description` or `images` are offered as a list of cards, each with its description
 * and its images, which step one by one.
 */
export const SelectBlock = ({ node, className }: BlockProps) => {
  // Its own words for a pick left out, such as "Pick the person from the app's users"
  const { requiredText } = propsOf<ChoiceInputProps>(node)
  const { props, scope, input, field } = useInput(node, () => (requiredText === undefined ? {} : { requiredText }))
  // A compact form's cards keep room above their label
  const density = useDensity()
  const choice = props as ChoiceInputProps
  // A combobox types its search in its own box, which lists what the function answered under it
  const combobox = choice.combobox === true && isFunctionChoices(choice.choices) && choice.choices.search !== undefined
  const picker = usePickerSearch()
  const [picked, setPicked] = useState('')
  const fromFunction = useFunctionChoices(isFunctionChoices(choice.choices) ? choice.choices : undefined, scope, field.label, combobox ? picker.text : undefined)
  const choices = fromFunction ? fromFunction.choices : fixedChoices(choice.choices, scope)
  useOwnIds(input, choices, fromFunction?.reading)
  const value = shown(input.value ?? filledValue(scope, choice.value, wholePlaceholder))
  if (combobox && isFunctionChoices(choice.choices)) {
    const searched = choice.choices
    return (
      <div className={className}>
        <Field {...field}>
          <PickerCombobox
            search={picker}
            options={choices.map((entry) => ({ key: String(entry.id), label: entry.name, ...(entry.description !== undefined && { detail: entry.description }) }))}
            chosen={value === '' ? [] : [value]}
            several={false}
            closedText={picked}
            placeholder={searched.searchPlaceholder ?? ''}
            invalid={Boolean(field.error)}
            loading={fromFunction?.pending === true && picker.text.trim().length >= (searched.searchFrom ?? 1)}
            failed={false}
            {...(searched.searchLabel !== undefined && { name: searched.searchLabel })}
            // Its list opens once a search of enough characters answered, in the app's words for none
            ready={picker.text.trim().length >= (searched.searchFrom ?? 1) && fromFunction?.pending !== true}
            {...(typeof choice.none === 'string' && { noneText: filledText(scope, choice.none) ?? choice.none })}
            {...(fromFunction?.error && { failure: fromFunction.error instanceof Error ? fromFunction.error.message : String(fromFunction.error) })}
            onChoose={(option) => {
              setPicked(option.label)
              input.choose(choiceOf(choices, option.key)?.id ?? option.key)
            }}
          />
        </Field>
      </div>
    )
  }
  const offered = value === '' || choiceOf(choices, value) ? choices : [{ id: value, name: value }, ...choices]
  const empty = value === ''
  // Once it read none, its sentence in place of the choices, under the search that found none, if any
  const none = typeof choice.none === 'string' ? filledText(scope, choice.none) : undefined
  if (none !== undefined && offered.length === 0 && !fromFunction?.pending) {
    return (
      <div className={className}>
        <Field {...field}>
          {fromFunction?.search}
          <p role="status" className="text-muted-foreground">
            {none}
          </p>
        </Field>
      </div>
    )
  }
  // Choices that say or show what they mean are offered as cards, each with its line and its pictures
  if (choice.cards === true || choice.cards === 'radio' || choice.cards === 'ring' || offered.some((entry) => entry.description !== undefined || entry.images !== undefined || entry.details !== undefined)) {
    return (
      <div className={cn(className, density === 'compact' && 'pt-4')}>
        {/* With `legend`, its label is the legend of the fieldset the cards are */}
        <Field {...field} {...(choice.legend === true && { labelHidden: true })}>
          {fromFunction?.search}
          <Choices name={props.name} label={field.label} legend={choice.legend === true} {...((choice.cards === 'radio' || choice.cards === 'ring') && { look: choice.cards })} options={offered.map((entry) => ({ value: String(entry.id), label: entry.name, ...(entry.description !== undefined && { description: entry.description }), ...(entry.details !== undefined && { details: entry.details }), ...(entry.images && { pictures: <ChoicePictures name={entry.name} images={entry.images} /> }) }))} value={value} onChange={(next) => input.choose(choiceOf(offered, next)?.id ?? next)} />
        </Field>
      </div>
    )
  }
  return (
    <div className={className}>
      <Field {...field}>
        {fromFunction?.search}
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
  const choices = fixedChoices((props as ChoiceInputProps).choices, scope)
  useOwnIds(input, choices)
  return (
    <div className={className}>
      <Field {...field}>
        <Segmented value={shown(input.value)} options={choices.map((entry) => ({ value: String(entry.id), label: entry.name }))} label={field.label} onChange={(next) => input.choose(choiceOf(choices, next)?.id ?? next)} />
      </Field>
    </div>
  )
}

/** A `TypedConfirm` block: a box to type its `value` into, which the form refuses until what is typed is that text. */
export const TypedConfirmBlock = ({ node, className }: BlockProps) => {
  const { input, field } = useInput(node, (scope) => ({ matches: filledText(scope, propsOf<TypedConfirmProps>(node).value) ?? '' }))
  return (
    <div className={className}>
      <Field {...field}>
        <Input type="text" autoComplete="off" spellCheck={false} value={shown(input.value)} invalid={Boolean(field.error)} onChange={(event) => input.choose(event.target.value)} />
      </Field>
    </div>
  )
}

/**
 * A `Checklist` block: a box to tick for each of its choices, its form value the ids ticked, in the choices' order;
 * with `all`, the form refuses it until every box is ticked. Choices a function answers come in pages, the next with More.
 */
export const ChecklistBlock = ({ node, className }: BlockProps) => {
  const props = propsOf<ChecklistProps>(node)
  const { scope, input, field } = useInput(node, (inner) => (props.all ? { every: fixedChoices(props.choices, inner).map((choice) => choice.id) } : {}))
  const paged = usePagedFunctionChoices(functionChoicesOf(node), scope)
  const choices = paged?.choices ?? fixedChoices(props.choices, scope)
  const selected = Array.isArray(input.value) ? input.value.map(String) : []
  const selection = checklistSelection(choices, selected)
  const invalid = choices.filter((choice) => choice.coversAll).length > 1
  const readFailed = useFlowForm()?.readFailed
  const id = useId()
  useLayoutEffect(() => {
    if (!invalid) return
    readFailed?.(id, [{ message: text('multipleCoveringChoices') }])
    return () => readFailed?.(id, [])
  }, [invalid, readFailed, id])
  useOwnIds(input, choices, paged?.reading, selection.covered && !invalid)
  if (invalid) return null
  const tick = (ids: string[]) => {
    const picked = new Set(ids)
    input.choose(choices.filter((choice) => picked.has(String(choice.id))).map((choice) => choice.id))
  }
  return (
    <div className={className}>
      <Field {...field}>
        {selection.covering ? (
          <ChecklistOptions key={selection.covering.id} label={field.label} selection={selection} onChange={tick} />
        ) : (
          <ChecklistInput label={field.label} boxes={choices.map((choice) => choice.name)} ticked={choices.filter((choice) => selection.checked.has(String(choice.id))).map((choice) => choice.name)}
            onChange={(names) => input.choose(choices.filter((choice) => names.includes(choice.name)).map((choice) => choice.id))} />
        )}
        {paged?.more && (
          <Button type="button" variant="secondary" size="sm" className="mt-2" loading={paged.loading} onClick={paged.more}>
            {text('moreChoices')}
          </Button>
        )}
      </Field>
    </div>
  )
}

/**
 * A `RecordInput` block: a record of its resource, or with `multiple` several, picked with the relation picker's search,
 * its form value the key as text or the list of keys.
 */
export const RecordInputBlock = ({ node, className }: BlockProps) => {
  const { props, input, field } = useInput(node)
  const { resource, can, multiple } = props as RecordInputProps
  // The keys as the resource has them, a number for an integer key, so a body slot sends them as the API takes them
  const target = useAdminMeta().resources[resource]
  const typed = (key: string) => keyValue(target, key)
  const keys = Array.isArray(input.value) ? input.value.map(String) : input.value === undefined || input.value === null || input.value === '' ? [] : [String(input.value)]
  return (
    <div className={className}>
      <Field {...field}>
        {multiple ? (
          <RecordPicker resource={resource} can={can} multiple value={keys} invalid={Boolean(field.error)} onChange={(picked) => input.choose(picked.map(typed))} />
        ) : (
          <RecordPicker resource={resource} can={can} value={keys[0]} invalid={Boolean(field.error)} onChange={(picked) => input.choose(typed(picked))} />
        )}
      </Field>
    </div>
  )
}

/** A `Confirm` block: a button whose press is its answer, `true`, which then shows no more until something empties it. */
export const ConfirmBlock = ({ node, className }: BlockProps) => {
  const { input, field } = useInput(node)
  if (input.value === true) return null
  return (
    <div className={className}>
      <div className="flex flex-col items-start gap-1">
        <Button type="button" variant="primary" className="max-sm:min-h-11" onClick={() => input.choose(true)}>
          {field.label}
        </Button>
        {field.help !== undefined && <p className="text-muted-foreground">{field.help}</p>}
        {field.error !== undefined && <p className="text-danger">{field.error}</p>}
      </div>
    </div>
  )
}
