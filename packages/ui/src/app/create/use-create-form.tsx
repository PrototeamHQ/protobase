import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../primitives/button'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isApiError, type ProblemError } from '@protobase/client'
import { createSections, type FieldControl } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { queryText } from '../dialogs/flow-steps'
import { filledValue } from '../dialogs/form-scope'
import type { AppAddress } from '@protobase/schema'
import { useClient, useResourceClient } from '../../data/api-provider'
import { invalidateResource } from '../../data/query-keys'
import { humanize } from '../../live/naming'
import { recordKey } from '../../live/model-helpers'
import { comparedValue } from '../../live/field-values'
import { fetchLabels } from '../../live/relation-labels'
import { Field } from '../../record-view/field'
import { FieldEditor } from '../field-editor'
import { fieldErrors, fieldMessage } from '../field-errors'
import { isWideField } from '../field-types/shown-widget'
import { useAdminMeta } from '../meta-gate'
import { builtInFields } from '../field-types/built-in-fields'
import { useFocusFirstInvalid } from '../use-focus-first-invalid'
import { useDebounced } from '../../lib/use-debounced'
import { checkProblems, isCountInRange } from './form-checks'
import { nothingSaved, useLiveSave, type SaveMode } from '../use-live-save'
import { createBody, emptiedBody, givenValue, hasDatabaseDefault, initialDraft, isChosen, isRequired, numberDefault, openedDraft, untouchedAnswers, type Draft } from './create-values'
import type { CreateFormField } from './create-record-form'
import type { FieldShown, RecordForm, UploadState } from './record-form'
import { text } from './messages'
import type { FormState } from '../state/form-state-store'

/** A value a required field may not be sent with: none, empty text, or a chosen record with no key. */
export const isEmptyValue = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (isChosen(value) && value.key === '')

const noFields: ReadonlySet<string> = new Set()

const seedAlphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** A random text of 16 letters and digits, from the browser's CSPRNG. */
export const randomSeed = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => seedAlphabet[byte % seedAlphabet.length]).join('')

// A button beside a field that asks the form's defaults for a new value, busy while it asks
const RegenerateButton = ({ label, onPress }: { label: string; onPress: () => Promise<void> }) => {
  const asked = useMutation({ mutationFn: onPress })
  return (
    <Button type="button" variant="secondary" className="max-sm:min-h-11" loading={asked.isPending} onClick={() => asked.mutate()}>
      {label}
    </Button>
  )
}

const without = <V,>(source: Record<string, V>, name: string): Record<string, V> => Object.fromEntries(Object.entries(source).filter(([key]) => key !== name))

/** An API function whose answer fills the fields nobody gave, read with `query`, whose `{{@form.<field>}}` slots read the form. */
export type CreateDefaults = {
  function: string
  query?: Readonly<Record<string, string | number | boolean | null>>
  /** The query parameter that carries a random text made once per visit, as a create page's `defaultsSeed` names it. */
  seed?: string
}

export type CreateFormOptions = {
  resource: string
  /** What the form starts with, by field, as a create address gives it. */
  values?: Readonly<Record<string, string>> | undefined
  /** Values sent with every create, over what the form answers, whether or not it shows their fields, such as the parent record's key. */
  sent?: Readonly<Record<string, unknown>>
  /**
   * Gets the new record, and its address. A create of a record that exists under a unique key opens that one instead.
   * `made` is every record a create made, with the answers each was sent; several when the form makes more at once.
   */
  onCreated: (record: Record<string, unknown> | undefined, opens: AppAddress, made?: MadeRecord[]) => void
  /** Where it says it saved: a toast, or the view's own way by default. */
  feedback?: SaveMode
  /** The fields the form asks for, as a create page's `FieldInput`s name them; the view's create sections' when omitted. */
  fields?: readonly string[]
  /** Fills the fields nobody gave from an API function's answer, as a create page's `defaults` read it, again when `query` changes. */
  defaults?: CreateDefaults
  /** How many records it makes at once, as a create page's `CreateCount` asks: `@form.<name>`, and the text fields that end in each one's number. */
  count?: { name: string; numbered: readonly string[]; max?: number }
  /**
   * Posts the fields to this API function instead of creating the record, as a create page's `call` says, and hands
   * `onAnswered` its answer with what it sent; a refusal shows under the fields it names, as a create's does.
   */
  call?: { function: string; onAnswered: (answer: unknown, sent: Record<string, unknown>) => void }
  /** Sends the fields elsewhere than a create or a function, as a form template's page does; a refusal shows under the fields it names. */
  send?: (body: Record<string, unknown>, options: { unfinished: boolean }) => Promise<void>
  /** The answers it opens with, by field, as a record's fields give them, for a form that was filled in before. */
  answers?: Readonly<Record<string, unknown>>
  /** The fields each field empties when the person changes it, as a create page's `FieldInput`s' `clears` say. */
  clears?: Readonly<Record<string, readonly string[]>>
  /** The fields no condition lets show, which a create page that clears what it hides sends empty. */
  hidden?: ReadonlySet<string>
  /** The title of a failure to create, in place of "Could not save", as a create page's `errorTitle` says. */
  failureTitle?: string
  /** An API function the answers are posted to as they change, whose answer's `errors` say what is wrong, as a create page's `validate` says. */
  validate?: string
}

/** A record a create made: what the server answered, and the answers it was sent. */
export type MadeRecord = { record: Record<string, unknown>; sent: Record<string, unknown> }

/** The bodies of `count` records made from `body`, each text field of `numbered` ending in its number when there are several. */
export const numberedBodies = (body: Record<string, unknown>, count: number, numbered: readonly string[]) => {
  if (count === 1) return [body]
  return Array.from({ length: count }, (_, index) => ({
    ...body,
    ...Object.fromEntries(numbered.flatMap((name) => (typeof body[name] === 'string' && body[name] !== '' ? [[name, `${body[name]}-${index + 1}`]] : []))),
  }))
}

// How many the address says a form that asks makes, when that is a whole number from 2 to its most
const givenCount = (counted: CreateFormOptions['count'], values: CreateFormOptions['values']) => {
  const given = counted ? Number(values?.[counted.name]) : Number.NaN
  return Number.isInteger(given) && given > 1 && given <= (counted?.max ?? Number.POSITIVE_INFINITY) ? given : 1
}

// A value an answer gives a field, as the form holds a value the address gives: text, a boolean, a chosen record
const answerValue = (field: Parameters<typeof givenValue>[0], value: unknown) => (typeof value === 'boolean' && field.type === 'boolean' ? value : givenValue(field, value === null || value === undefined ? '' : String(value)))

/** A value as `@form.<field>` reads it: a chosen record as its key. */
const formValue = (value: unknown) => (isChosen(value) ? value.key : value)

/**
 * The state of a form that creates a record: for the create page, from its tree's `FieldInput`s, and for a form in place,
 * such as in a focus page's panel, from the view's sections. `sections` draw its fields, `input` draws one, `set` gives
 * one a value from outside, `fill` several as an address would, and `submit` sends what is filled in, with `extra` on
 * top and `unfinished` without its required fields, resolving to whether it did; while one is under way another sends nothing.
 */
export const useCreateForm = ({ resource, values, sent, onCreated, feedback: mode, fields: asked, defaults, count: counted, call, send: sendTo, clears = {}, hidden = noFields, validate, failureTitle, answers }: CreateFormOptions) => {
  const meta = useAdminMeta()
  const model = meta.resources[resource]!
  const view = meta.views[resource]
  const client = useClient()
  const resourceClient = useResourceClient(resource)
  const queryClient = useQueryClient()
  const fieldTypes = builtInFields
  const noun = view?.names?.singular ?? humanize(resource)
  const feedback = useLiveSave(mode ?? view?.saveFeedback ?? 'toast', text('subject', { noun }), failureTitle)
  const shape = createSections(model, view, { details: text('details'), otherFields: text('otherFields') })
  const names = asked ?? shape.flatMap((section) => section.fields)
  const [opened] = useState<Draft>(() => openedDraft(model, answers ?? {}))
  const [draft, setDraft] = useState<Draft>(() => ({ ...initialDraft(model, names, values), ...opened }))
  // The answers it opened with that nobody changed since, which are as the API wrote them: the same text typed again is not,
  // as `1.234` typed in Dutch is above a thousand
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set(Object.keys(opened)))
  const change = (names: readonly string[]) => setKept((known) => new Set([...known].filter((name) => !names.includes(name))))
  // The fields the person, the address, a file or a site gave: a default the function answers never stands in for them
  const [given, setGiven] = useState<ReadonlySet<string>>(() => new Set(Object.keys(values ?? {})))
  const [errors, setErrors] = useState<Record<string, ProblemError>>({})
  const [data, setData] = useState<Record<string, unknown>>({})
  const [labels, setLabels] = useState<Record<string, string>>({})
  // How many creates were turned down for their answers, by the form or the server
  const [rejections, setRejections] = useState(0)
  const ref = useFocusFirstInvalid<HTMLFormElement>(rejections)
  const [touched, setTouched] = useState(false)
  // The fields a `FieldInput` that shows says are required, by how many say so, refused empty when the form is sent
  const [required, setRequired] = useState<ReadonlyMap<string, number>>(new Map())
  const require = useCallback((name: string) => {
    setRequired((known) => new Map(known).set(name, (known.get(name) ?? 0) + 1))
    return () => setRequired((known) => new Map(known).set(name, (known.get(name) ?? 1) - 1))
  }, [])
  // The fields a `FieldInput` shows disabled, by how many say so, sent empty
  const [disabled, setDisabled] = useState<ReadonlyMap<string, number>>(new Map())
  const disable = useCallback((name: string) => {
    setDisabled((known) => new Map(known).set(name, (known.get(name) ?? 0) + 1))
    return () => setDisabled((known) => new Map(known).set(name, (known.get(name) ?? 1) - 1))
  }, [])
  // The fields whose file is still on its way, or did not arrive. A layout asks a field once where both can show
  // (`askedTogether`), so each has one upload, which goes on when another branch draws the field
  const [uploads, setUploads] = useState<ReadonlyMap<string, UploadState>>(new Map())
  const onUpload = useCallback((name: string, state: UploadState | undefined) => {
    setUploads((known) => new Map(state ? [...known, [name, state]] : [...known].filter(([other]) => other !== name)))
    setErrors((known) => (known[name]?.code?.startsWith('upload-') ? without(known, name) : known))
  }, [])
  // How many records it makes: one unless the form asks, or the address says how many it asked for
  const [count, setCounted] = useState(() => givenCount(counted, values))
  // Whether the person changed how many, so a check's problem with it shows under it
  const [countGiven, setCountGiven] = useState(false)
  const setCount = useCallback((next: number) => {
    setCountGiven(true)
    setCounted(next)
  }, [])
  // Whether Create was pressed, after which every check's problem shows, not only those of fields given
  const [submitted, setSubmitted] = useState(false)
  // A create under way, whatever the feedback shows: a second press sends nothing, so it never makes two records
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)

  // Read again when a value its query reads changes: what was given or the record's own default, never what it answered
  const draftValues = Object.fromEntries(Object.entries(draft).map(([name, value]) => [name, formValue(value)]))
  // A random text made once per visit, so what the function makes up from it stays the same as the query changes
  const [seed] = useState(randomSeed)
  const defaultsText = (extra: Record<string, string>) =>
    defaults && queryText({ ...Object.fromEntries(Object.entries(defaults.query ?? {}).map(([key, value]) => [key, filledValue({ stack: [], form: draftValues }, value, wholePlaceholder)])), ...(defaults.seed !== undefined && { [defaults.seed]: seed }), ...extra })
  const defaultsQuery = defaultsText({})
  const defaultsRead = useQuery({
    queryKey: ['create-defaults', resource, defaults?.function, defaultsQuery],
    queryFn: () => resourceClient.invoke<unknown>(defaults!.function, { query: defaultsQuery! }),
    enabled: defaults !== undefined,
    placeholderData: keepPreviousData,
    retry: false,
  })
  const answer = defaultsRead.data
  const answered = typeof answer === 'object' && answer !== null && !Array.isArray(answer) ? (answer as Record<string, unknown>) : {}
  // What the form holds: what was given or it opened with, else the function's default, else the record's own literal default; a
  // disabled field holds nothing
  const current: Draft = { ...draft }
  const emptied = new Set([...hidden, ...[...disabled].flatMap(([name, count]) => (count > 0 ? [name] : []))])
  for (const name of names) {
    const field = model.fields[name]
    if (field && !given.has(name) && !kept.has(name) && Object.hasOwn(answered, name)) current[name] = answerValue(field, answered[name])
    if (field && (disabled.get(name) ?? 0) > 0) current[name] = field.type === 'boolean' ? false : ''
  }

  // The answers as Create would send them, checked by the form's function as they change, once typing pauses
  const checkedBody = (): Record<string, unknown> => ({ ...emptiedBody(model, createBody(model, meta.resources, current), emptied), ...(counted && { [counted.name]: count }) })
  const checkedText = validate === undefined ? undefined : JSON.stringify(checkedBody())
  const settledText = useDebounced(checkedText, 300)
  const checkQuery = (text: string) => ({ queryKey: ['create-checks', resource, validate, text], queryFn: () => resourceClient.invoke<unknown>(validate!, { method: 'POST', body: JSON.parse(text) as Record<string, unknown> }), retry: false })
  const checked = useQuery({ ...checkQuery(settledText ?? ''), enabled: settledText !== undefined, placeholderData: keepPreviousData })
  const problems = checkProblems(checked.data)
  // A problem shows under a field once it was given, or once Create was pressed
  const shownProblem = (name: string) => (Object.hasOwn(problems, name) && (submitted || given.has(name) || (name === counted?.name && countGiven)) ? problems[name] : undefined)
  const countProblem = counted && !isCountInRange(count, counted.max) ? text('countRange', { max: counted.max ?? 1 }) : undefined

  // A relation given by its key, by the address or an answer, shows the name of the record it points at once that has loaded.
  const unnamed = names.flatMap((name) => {
    const value = current[name]
    return isChosen(value) && value.label === value.key && labels[`${name}:${value.key}`] === undefined ? [[name, value.key] as const] : []
  })
  const unnamedKey = JSON.stringify(unnamed)
  useEffect(() => {
    for (const [name, key] of JSON.parse(unnamedKey) as Array<[string, string]>) {
      const target = meta.resources[model.fields[name]?.relation?.resource ?? '']
      if (!target) continue
      void fetchLabels(queryClient, client, target, [key], meta.views[target.name]).then((found) => {
        const label = found.get(key)
        if (label) setLabels((known) => ({ ...known, [`${name}:${key}`]: label }))
      })
    }
  }, [unnamedKey, meta, model, client, queryClient])
  const labelled = (name: string, value: unknown) => (isChosen(value) ? { ...value, label: labels[`${name}:${value.key}`] ?? value.label } : value)

  // A change empties the fields it rules out, which go back to what fills them by default
  const set = (name: string, value: unknown) => {
    const cleared = (clears[name] ?? []).filter((other) => other !== name)
    setErrors((known) => [name, ...cleared].reduce((left, field) => without(left, field), known))
    setTouched(true)
    change([name, ...cleared])
    setGiven((known) => new Set([...known].filter((field) => !cleared.includes(field))).add(name))
    setDraft((known) => ({ ...Object.fromEntries(Object.entries(known).filter(([field]) => !cleared.includes(field))), [name]: value }))
  }

  // A new value the function makes up for one field, with a new seed, which the field then keeps as if it were typed
  const regenerate = async (name: string) => {
    const query = defaultsText({ regenerate: name, ...(defaults?.seed !== undefined && { [defaults.seed]: randomSeed() }) })
    if (!defaults || !query) return
    const fresh = await resourceClient.invoke<unknown>(defaults.function, { query })
    const field = model.fields[name]
    if (field && typeof fresh === 'object' && fresh !== null && Object.hasOwn(fresh, name)) set(name, answerValue(field, (fresh as Record<string, unknown>)[name]))
  }

  const fill = (filled: Readonly<Record<string, unknown>>) => {
    const taken = Object.entries(filled).flatMap(([name, value]) => (names.includes(name) && model.fields[name] ? [[name, answerValue(model.fields[name]!, value)] as const] : []))
    if (taken.length === 0) return
    setTouched(true)
    change(taken.map(([name]) => name))
    setGiven((known) => new Set([...known, ...taken.map(([name]) => name)]))
    setDraft((known) => ({ ...known, ...Object.fromEntries(taken) }))
  }

  const submit = async (extra: Record<string, unknown> = {}, { unfinished = false } = {}) => {
    if (sending.current) return false
    sending.current = true
    setBusy(true)
    try {
      return await send(extra, unfinished)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const send = async (extra: Record<string, unknown>, unfinished: boolean) => {
    setSubmitted(!unfinished)
    // A required field left empty is refused before anything is sent, under the field, as the server would refuse it
    const missing = unfinished ? [] : [...required].flatMap(([name, count]) => (count > 0 && !emptied.has(name) && isEmptyValue(current[name]) ? [name] : []))
    if (missing.length > 0) {
      setErrors((known) => ({ ...known, ...Object.fromEntries(missing.map((name) => [name, { code: 'required', field: name, message: text('requiredField') }])) }))
      setRejections((count) => count + 1)
      return false
    }
    // Nor is it sent without a file someone chose: one still on its way, or one that failed and was not taken out
    const held = [...uploads].filter(([name]) => !emptied.has(name))
    if (held.length > 0) {
      setErrors((known) => ({ ...known, ...Object.fromEntries(held.map(([name, state]) => [name, { code: `upload-${state}`, field: name, message: text(state === 'running' ? 'stillUploading' : 'uploadFailed') }])) }))
      setRejections((count) => count + 1)
      return false
    }
    // So is how many, out of range, under its input, which a form in steps moves to; and what the form's checks find
    // wrong with the answers as they are now
    if (countProblem) {
      setRejections((count) => count + 1)
      return false
    }
    if (checkedText !== undefined) {
      const checked = await queryClient.fetchQuery(checkQuery(checkedText)).then(
        (answer) => ({ answer }),
        (error: unknown) => ({ error }),
      )
      // A check that failed says why as a failed create does, and sends nothing
      if ('error' in checked) return feedback.run(() => Promise.reject(checked.error), { checking: true })
      if (Object.keys(checkProblems(checked.answer)).length > 0) {
        setRejections((count) => count + 1)
        return false
      }
    }
    return feedback.run(async () => {
      const bodies = numberedBodies({ ...emptiedBody(model, untouchedAnswers(model, createBody(model, meta.resources, current), kept, answers ?? {}), emptied), ...sent, ...extra }, counted ? count : 1, counted?.numbered ?? [])
      let made: MadeRecord[] = []
      try {
        if (call) {
          const answer = await resourceClient.invoke<unknown>(call.function, { method: 'POST', body: bodies[0]! })
          call.onAnswered(answer, bodies[0]!)
          return nothingSaved
        }
        if (sendTo) {
          await sendTo(bodies[0]!, { unfinished })
          return nothingSaved
        }
        // Several are made in one transaction: all of them, or none
        made =
          bodies.length === 1
            ? [{ record: (await client.create(resource, bodies[0]!)).record, sent: bodies[0]! }]
            : (await client.batchWrite(bodies.map((data) => ({ op: 'create' as const, resource, data })))).results.flatMap((result, index) => (result.op === 'create' ? [{ record: result.record, sent: bodies[index]! }] : []))
      } catch (error) {
        // The record it repeats, under a unique key the resource opens instead (`.openExisting()`), opens as a new one would
        const existing = isApiError(error) ? error.existing : undefined
        if (existing) {
          onCreated(undefined, { kind: 'record', resource, key: existing.key })
          return nothingSaved
        }
        const found = fieldErrors(error)
        setErrors(found)
        if (Object.keys(found).length > 0) setRejections((count) => count + 1)
        throw error
      }
      void invalidateResource(queryClient, [resource])
      const [first] = made
      const opens: AppAddress = made.length === 1 ? { kind: 'record', resource, key: recordKey(model, first!.record) } : { kind: 'list', resource }
      onCreated(first?.record, opens, made)
    })
  }

  // One field as the form draws it: its label, help, whether it is required, the server's problem with it, and its editor
  const fieldOf = (name: string, control?: FieldControl, required?: boolean, off?: boolean, plain?: boolean): CreateFormField | undefined => {
    const field = model.fields[name]
    if (!field) return
    const value = labelled(name, current[name])
    const target = field.relation ? meta.resources[field.relation.resource] : undefined
    const label = view?.fields[name]?.label ?? humanize(name)
    const problem = errors[name]
    return {
      name,
      label,
      help: view?.fields[name]?.help,
      required: required ?? isRequired(field),
      error: problem ? fieldMessage(field, label, problem) : shownProblem(name),
      wide: isWideField(fieldTypes, field, view?.fields[name]),
      editor: (
        <FieldEditor
          field={field}
          hints={view?.fields[name]}
          value={isChosen(value) ? value.key : (value ?? (field.type === 'boolean' ? false : ''))}
          stored={off ? (field.type === 'boolean' ? false : null) : undefined}
          {...(off && { locked: true })}
          {...(plain && { plain: true })}
          relationLabel={isChosen(value) ? value.label : undefined}
          placeholder={hasDatabaseDefault(field) ? text('setByDatabase') : numberDefault(field)}
          relationPicker={target ? { target, view: meta.views[target.name], form: (other) => current[other] } : undefined}
          invalid={Boolean(errors[name])}
          resource={model.name}
          {...(control && { control })}
          onChange={(next) => set(name, next)}
        />
      ),
    }
  }

  const input = (name: string, shown: FieldShown = {}): ReactNode => {
    const field = fieldOf(name, shown.control, shown.required, shown.disabled, shown.plain)
    if (!field) return null
    const again = shown.regenerate !== undefined && defaults !== undefined && !shown.disabled ? <RegenerateButton label={shown.regenerate} onPress={() => regenerate(name)} /> : null
    return (
      <Field name={field.name} label={shown.label ?? field.label} required={field.required} help={shown.help ?? field.help} error={field.error} wide={field.wide}>
        {again ? (
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">{field.editor}</div>
            {again}
          </div>
        ) : (
          field.editor
        )}
      </Field>
    )
  }

  const sections = shape.map((section) => ({ title: section.title, help: section.help, fields: section.fields.flatMap((name) => fieldOf(name) ?? []) }))

  const counting = counted ? { [counted.name]: count } : {}
  const compared = names.map((name) => comparedValue(model.fields[name], formValue(current[name]), kept.has(name) ? '.' : undefined))
  const formValues = useMemo(() => ({ ...Object.fromEntries(names.map((name, at) => [name, compared[at]])), ...counting }), [JSON.stringify(compared), count])
  // How many it makes, out of range once Create was pressed, is refused until it is put right
  const refusedCount = submitted && counted && countProblem ? { [counted.name]: countProblem } : {}
  const refused = new Set([...Object.keys(errors), ...Object.keys(refusedCount), ...[...uploads.keys()].filter((name) => !emptied.has(name))])
  // A check's problems with no field of the form show above it once Create was pressed
  const elsewhere = Object.entries(problems).flatMap(([name, message]) => (names.includes(name) || name === counted?.name ? [] : [message]))
  const message = feedback.message ?? (submitted && elsewhere.length > 0 ? elsewhere.join(' ') : undefined)
  const problemOf = (name: string) => (name === counted?.name ? (countProblem ?? shownProblem(name)) : shownProblem(name))
  // What `@form.<state>` reads of it: a required field left empty, a field's or a check's problem, and its send
  const missing = [...required].some(([name, many]) => many > 0 && !emptied.has(name) && isEmptyValue(current[name]))
  const state: FormState = {
    filled: !missing,
    answered: names.every((name) => emptied.has(name) || !isEmptyValue(current[name])),
    valid: !missing && Object.keys(errors).length === 0 && Object.keys(problems).length === 0 && !countProblem,
    dirty: touched,
    sending: busy,
    failed: feedback.message !== undefined,
    sent: false,
    errors: { ...Object.fromEntries(Object.entries(errors).map(([name, problem]) => [name, problem.message])), ...refusedCount },
    has: Object.fromEntries(names.map((name) => [name, !isEmptyValue(current[name])])),
  }
  const form: RecordForm = { values: formValues, data, refused, refusals: rejections, problemOf, input, answered: (name, value) => setData((known) => ({ ...known, [name]: value })), fill, require, disable, uploads, onUpload, state }

  return { ref, sections, set, fill, submit, touched, saving: busy, message, defaultsFailure: defaultsRead.error ?? undefined, form, given, count, setCount }
}

export type CreateForm = ReturnType<typeof useCreateForm>
