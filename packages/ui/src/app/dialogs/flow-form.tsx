import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isAnswer, useFormStateStore, type FormState } from '../state/form-state-store'
import { StateStoresProvider } from '../state/state-stores'
import { formInputTypes, secretInputNames, walkOwnForm, walkTree, type LayoutNode } from '@protobase/layout'
import { holdsButton, openErrors, placedErrors, type ErrorSources, type FormError } from './form-errors'
import { validationErrors, type InputRule } from './form-validation'
import { useRecordForm } from '../create/record-form'
import { useReadData } from '../pages/read-data'
import { maskedFormErrors } from '../pages/action-inputs/secret-mask'

// A dialog's form: what each of its inputs holds, what its function reads answered, and the errors it shows. Each input
// of the tree holds a value from the start, its `defaultValue` until it is changed, and keeps it while a `Show` hides
// it; one that draws fills its default where it draws, and only a drawn input is checked and shows errors.

// `native`: the browser's own checks (`browserChecks`), which never hold a button: pressing it again checks again
type Registered = InputRule & { fallback: unknown; drawn: boolean; takesRefusal?: true; native?: true }

type FlowForm = {
  /** Each drawn input's value: what was chosen in it, else its default. */
  values: Readonly<Record<string, unknown>>
  /** The values `@form` reads where a block draws: all but the secret inputs', which only the button's calls get. */
  shown: Readonly<Record<string, unknown>>
  /** Each function read's answer, by its name. */
  data: Readonly<Record<string, unknown>>
  /** The errors under each drawn input, and those no drawn input claims. */
  errors: { byInput: Record<string, FormError[]>; rest: FormError[]; refused?: { input: string; errors: FormError[] } }
  /** Whether an `<Errors />` shows the rest; the form shows them first otherwise. */
  errorsPlaced: boolean
  /** The title over the errors no input claims, such as a page form's `errorTitle`. */
  errorTitle?: string
  /** What was chosen in each input, without the defaults `values` holds for the rest. */
  chosen: Readonly<Record<string, unknown>>
  choose: (name: string, value: unknown) => void
  /** Holds an input at a value while something else decides it, over what was chosen, which it holds again once let go. */
  hold: (name: string, value: unknown) => () => void
  /** Takes back what was chosen in an input, which then holds its `defaultValue` again, as a change of it. */
  clear: (name: string) => void
  register: (name: string, input: Omit<Registered, 'drawn'>) => () => void
  placeErrors: () => () => void
  answered: (name: string, answer: unknown) => void
  /** A read's refusal, its input's own to say with `said`, which then holds the button and shows nowhere else. */
  readFailed: (name: string, errors: FormError[], options?: { said?: boolean }) => void
  /** Marks a function read as reading or not; while one is, its answer may be an earlier query's. */
  reading: (name: string, busy: boolean) => void
}

// Every input of the tree before any draws, holding its `defaultValue` when that is fixed; one filled where it draws
// gets it once it draws
const treeInputs = (tree: LayoutNode) => {
  const inputs = new Map<string, Registered>()
  walkOwnForm(tree, (node) => {
    if (node.custom || !formInputTypes.has(node.type)) return
    const { name, label, required, type, defaultValue } = node.props
    const fixed = defaultValue !== undefined && !String(defaultValue).includes('{{')
    inputs.set(String(name), { label: typeof label === 'string' ? label : label === false ? '' : String(name), required: required === true, ...(type === 'email' || type === 'number' || type === 'date' ? { type } : {}), fallback: fixed ? defaultValue : undefined, drawn: false })
  })
  return inputs
}

/** The names of the calls (`FunctionCall`s) whose answer a change of each input forgets, by the input. */
export const callResets = (tree: LayoutNode) => {
  const resets = new Map<string, string[]>()
  walkTree(tree, (node) => {
    if (node.custom || node.type !== 'FunctionCall' || typeof node.props.name !== 'string' || !Array.isArray(node.props.resetOn)) return
    for (const input of node.props.resetOn.map(String)) resets.set(input, [...(resets.get(input) ?? []), node.props.name])
  })
  return resets
}

/** `values` without those of the inputs named in `secrets`. */
export const withoutSecrets = (values: Readonly<Record<string, unknown>>, secrets: ReadonlySet<string>) =>
  secrets.size === 0 ? values : Object.fromEntries(Object.entries(values).filter(([name]) => !secrets.has(name)))

const FlowFormContext = createContext<FlowForm | undefined>(undefined)

/** An item of an `ItemsInput`, whose inputs go by its prefix in the form, `<name>.<index>.`, and are what `@form` reads inside it. */
const ItemFormContext = createContext<{ prefix: string } | undefined>(undefined)

export const ItemFormProvider = ItemFormContext.Provider

/** The values of one item's inputs, by their own names, from the form's values under its prefix. */
export const itemValues = (values: Readonly<Record<string, unknown>>, prefix: string) =>
  Object.fromEntries(Object.entries(values).flatMap(([name, value]) => (name.startsWith(prefix) && !name.slice(prefix.length).includes('.') ? [[name.slice(prefix.length), value]] : [])))

/** The prefix of the item a block sits in, `''` outside any. */
export const useItemPrefix = () => useContext(ItemFormContext)?.prefix ?? ''

/** The dialog's form around a block, or `undefined` outside a dialog. */
export const useFlowForm = () => useContext(FlowFormContext)

/**
 * What the form hands its flow: its answers and its reads' answers; `check` refuses what the browser can tell is wrong,
 * showing it under the inputs, and `fail` shows a call's errors.
 */
export type FlowFormHandle = {
  values: Readonly<Record<string, unknown>>
  /** What the person chose, without the defaults the rest of `values` holds, which Back keeps and nothing more. */
  chosen: Readonly<Record<string, unknown>>
  data: Readonly<Record<string, unknown>>
  /** Whether a read's problem is open, such as a file refused, with which nothing is sent whatever button is pressed. */
  refused: boolean
  /** Whether an input's check or a read's problem is open, which holds the dialog's button; a call's errors do not. */
  blocked: boolean
  /** Whether a function read is still reading, which holds the button too, so no answer goes out with an older read's. */
  busy: boolean
  /** Whether every drawn input is answered as its checks want, so a form that waits for its answers lets its button go. */
  complete: boolean
  check: () => boolean
  fail: (errors: FormError[]) => void
  /** Keeps an answer under its name, which `@data.<name>` reads, such as what a page's form was answered. */
  answer: (name: string, answer: unknown) => void
  /** Shows a read's problems under the inputs they name, such as what a page form's checks found; none clears them. */
  /** A read's refusal, its input's own to say with `said`, which then holds the button and shows nowhere else. */
  readFailed: (name: string, errors: FormError[], options?: { said?: boolean }) => void
  /** The inputs that draw now, which a `Show` that hides one leaves out. */
  drawn: ReadonlySet<string>
  /** Says how its send goes, which `@form.sending`, `@form.failed` and `@form.sent` read; a change of an answer clears what it said. */
  report: (state: SendState) => void
}

/** How a form's last send went: `sending` while its calls run, then `failed` or `sent` until an answer changes. */
export type SendState = 'idle' | 'sending' | 'failed' | 'sent'

// Two answers are the same when both are empty, such as a cleared text and none at all, or when they hold the same, a
// number and its text among them, as an answer from the page's address is text until its input's choices are known
const sameAnswer = (one: unknown, other: unknown) => (!isAnswer(one) && !isAnswer(other)) || answerText(one) === answerText(other)
const answerText = (answer: unknown) => JSON.stringify(answer, (_, value: unknown) => (typeof value === 'number' ? String(value) : value))

/**
 * The form of one dialog; `children` gets its handle, for the dialog's button. `given` are values chosen before it
 * opened, by input. With `keepRefusal`, a call's refusal stays while answers change, until the next send.
 */
export const FlowFormProvider = ({ tree, given, errorTitle, keepRefusal = false, children }: { tree: LayoutNode; given?: Readonly<Record<string, unknown>>; errorTitle?: string; keepRefusal?: boolean; children: (handle: FlowFormHandle) => ReactNode }) => {
  const [chosen, setChosen] = useState<Record<string, unknown>>(() => ({ ...given }))
  const [held, setHeld] = useState<Record<string, unknown>>({})
  const [inputs, setInputs] = useState<ReadonlyMap<string, Registered>>(() => treeInputs(tree))
  const [data, setData] = useState<Record<string, unknown>>({})
  const [sources, setSources] = useState<ErrorSources>({ checks: [], reads: {}, call: [] })
  const [containers, setContainers] = useState(0)
  const [busyReads, setBusyReads] = useState<ReadonlySet<string>>(new Set())
  const [send, setSend] = useState<SendState>('idle')

  const values = useMemo(() => Object.fromEntries([...inputs].map(([name, input]) => [name, Object.hasOwn(held, name) ? held[name] : Object.hasOwn(chosen, name) ? chosen[name] : input.fallback])), [inputs, chosen, held])
  const secrets = useMemo(() => new Set(secretInputNames(tree)), [tree])
  const shown = useMemo(() => withoutSecrets(values, secrets), [values, secrets])
  // The secret answers as they are now: a call's or a read's error that repeats one shows discs in its place
  const secretValues = useRef<string[]>([])
  secretValues.current = [...secrets].flatMap((name) => (typeof values[name] === 'string' && values[name] !== '' ? [values[name]] : []))
  const drawn = new Map([...inputs].filter(([, input]) => input.drawn))
  const all = openErrors(sources, new Set(drawn.keys()))
  const placed = placedErrors(all, new Set(drawn.keys()))
  // The first drawn input that takes the refusals no input claims says them in its help's place, out of the error box
  const taker = [...drawn].find(([, input]) => input.takesRefusal)?.[0]
  const errors = taker !== undefined && placed.rest.length > 0 ? { byInput: placed.byInput, rest: [], refused: { input: taker, errors: placed.rest } } : placed

  // The calls whose answer a change of each input forgets (`resetOn`), whether or not they draw now
  const resets = useMemo(() => callResets(tree), [tree])
  // A change clears its input's check and the last call's errors, which were about the answers before it, and forgets
  // the answers of the calls it resets, with their problems
  const changed = useCallback(
    (name: string) => {
      // A refusal kept until the next send stays, and so does that it failed
      if (!keepRefusal) setSend((current) => (current === 'sending' ? current : 'idle'))
      const forgotten = resets.get(name) ?? []
      setSources((current) => ({ ...current, checks: current.checks.filter((error) => error.field !== name), call: keepRefusal ? current.call : [], reads: Object.fromEntries(Object.entries(current.reads).filter(([read]) => !forgotten.some((call) => read === `call:${call}`))) }))
      if (forgotten.length > 0) setData((current) => (forgotten.some((call) => current[call] !== undefined) ? { ...current, ...Object.fromEntries(forgotten.map((call) => [call, undefined])) } : current))
    },
    [resets, keepRefusal],
  )
  const choose = useCallback(
    (name: string, value: unknown) => {
      setChosen((current) => ({ ...current, [name]: value }))
      changed(name)
    },
    [changed],
  )
  const clear = useCallback(
    (name: string) => {
      setChosen(({ [name]: _, ...rest }) => rest)
      changed(name)
    },
    [changed],
  )
  const hold = useCallback(
    (name: string, value: unknown) => {
      setHeld((current) => ({ ...current, [name]: value }))
      changed(name)
      return () => {
        setHeld(({ [name]: _, ...rest }) => rest)
        changed(name)
      }
    },
    [changed],
  )
  // A hidden input keeps the value it last drew with
  const register = useCallback((name: string, input: Omit<Registered, 'drawn'>) => {
    setInputs((current) => new Map(current).set(name, { ...input, drawn: true }))
    return () => setInputs((current) => new Map(current).set(name, { ...current.get(name)!, drawn: false }))
  }, [])
  const placeErrors = useCallback(() => {
    setContainers((count) => count + 1)
    return () => setContainers((count) => count - 1)
  }, [])
  const answered = useCallback((name: string, answer: unknown) => {
    setData((current) => (current[name] === answer ? current : { ...current, [name]: answer }))
    setSources((current) => (current.reads[name] ? { ...current, reads: Object.fromEntries(Object.entries(current.reads).filter(([read]) => read !== name)) } : current))
  }, [])
  const readFailed = useCallback(
    (name: string, failed: FormError[], { said = false }: { said?: boolean } = {}) =>
      setSources((current) => {
        const errors = maskedFormErrors(failed, secretValues.current)
        return { ...current, reads: { ...current.reads, [name]: said ? [] : errors }, said: { ...current.said, [name]: said ? errors : [] } }
      }),
    [],
  )
  const reading = useCallback((name: string, busy: boolean) => {
    setBusyReads((current) => {
      if (current.has(name) === busy) return current
      const next = new Set(current)
      if (busy) next.add(name)
      else next.delete(name)
      return next
    })
  }, [])

  // What `@form.<state>` reads: answered, valid, changed from where it started, and how its last send went
  const refused = validationErrors(drawn, values)
  const formState: FormState = {
    filled: !refused.some((error) => error.code === 'required'),
    answered: [...drawn.keys()].every((name) => isAnswer(values[name])),
    has: Object.fromEntries([...drawn.keys()].map((name) => [name, isAnswer(values[name])])),
    // Each input on its own: no check of its own refuses it, and nothing said of it is open
    ok: Object.fromEntries([...drawn.keys()].map((name) => [name, !refused.some((error) => error.field === name) && (errors.byInput[name] ?? []).length === 0])),
    valid: refused.length === 0 && !holdsButton(sources, new Set(drawn.keys())) && busyReads.size === 0,
    dirty: [...inputs.keys()].some((name) => Object.hasOwn(chosen, name) && !sameAnswer(chosen[name], given && Object.hasOwn(given, name) ? given[name] : inputs.get(name)?.fallback)),
    sending: send === 'sending',
    failed: send === 'failed',
    sent: send === 'sent',
    // A refusal no input names, whether the error box or the input that takes it says it
    ...(placed.rest[0] && { error: placed.rest[0].message }),
    errors: Object.fromEntries(Object.entries(errors.byInput).flatMap(([name, list]) => (list[0] ? [[name, list[0].message]] : []))),
  }
  // `@form.<state>` reads this store, so a block that reads one draws again when that one changes, not on every key
  const stores = useFormStateStore(formState)

  const form: FlowForm = { values, chosen, shown, data, errors, errorsPlaced: containers > 0, ...(errorTitle !== undefined && { errorTitle }), choose, hold, clear, register, placeErrors, answered, readFailed, reading }
  const handle: FlowFormHandle = {
    values,
    chosen,
    data,
    // A browser's own check holds nothing, so pressing again moves the focus to it and says it again, as the browser does
    refused: holdsButton({ ...sources, checks: [] }, new Set(drawn.keys())),
    blocked: holdsButton({ ...sources, checks: sources.checks.filter((error) => error.field === undefined || !drawn.get(error.field)?.native) }, new Set(drawn.keys())),
    busy: busyReads.size > 0,
    complete: refused.length === 0,
    check: () => {
      const refused = validationErrors(drawn, values)
      setSources((current) => ({ ...current, checks: refused }))
      return refused.length === 0
    },
    fail: (failed) => setSources((current) => ({ ...current, call: maskedFormErrors(failed, secretValues.current) })),
    answer: answered,
    readFailed,
    drawn: new Set(drawn.keys()),
    report: (state) => {
      // A new send clears a refusal kept from the one before
      if (keepRefusal && state === 'sending') setSources((current) => ({ ...current, call: [] }))
      setSend(state)
    },
  }
  return (
    <FlowFormContext.Provider value={form}>
      <StateStoresProvider stores={stores}>{children(handle)}</StateStoresProvider>
    </FlowFormContext.Provider>
  )
}

/**
 * An input of the form while it draws: its value, a way to choose another and its errors. `fallback` is its form value
 * until it is changed, its `defaultValue` filled where it draws.
 */
export const useFormInput = (own: string, input: Omit<Registered, 'drawn'>) => {
  const form = useFlowForm()
  // An item's input goes by its item's prefix in the form, so each item's are its own
  const name = `${useContext(ItemFormContext)?.prefix ?? ''}${own}`
  if (!form) throw new Error(`The input "${name}" draws only in a dialog`)
  const { register } = form
  const { fallback, label, required, type, matches, every, pattern, patternText, minLength, minLengthText, requiredText, emailText, patterns, checkAs, takesRefusal, native } = input
  const rules = patterns === undefined ? undefined : JSON.stringify(patterns)
  const unchanged = Object.hasOwn(input, 'unchanged') ? { unchanged: input.unchanged } : undefined
  // The ids a checklist must hold, by their text, so a new list of the same ones registers nothing new
  const all = every === undefined ? undefined : JSON.stringify(every)
  const starting = unchanged === undefined ? undefined : JSON.stringify(unchanged.unchanged ?? null)
  useLayoutEffect(
    () =>
      register(name, {
        fallback,
        label,
        required,
        ...(type && { type }),
        ...(matches !== undefined && { matches }),
        ...(all !== undefined && { every: JSON.parse(all) as Array<string | number> }),
        ...(pattern !== undefined && { pattern }),
        ...(patternText !== undefined && { patternText }),
        ...(minLength !== undefined && { minLength }),
        ...(minLengthText !== undefined && { minLengthText }),
        ...(requiredText !== undefined && { requiredText }),
        ...(emailText !== undefined && { emailText }),
        ...(rules !== undefined && { patterns: JSON.parse(rules) as Array<{ match: string; text: string }> }),
        ...(checkAs !== undefined && { checkAs }),
        ...(starting !== undefined && { unchanged: JSON.parse(starting) as unknown }),
        ...(takesRefusal && { takesRefusal }),
        ...(native && { native }),
      }),
    [register, name, fallback, label, required, type, matches, all, pattern, patternText, minLength, minLengthText, requiredText, emailText, rules, checkAs, starting, takesRefusal, native],
  )
  return { value: Object.hasOwn(form.values, name) ? form.values[name] : fallback, chosen: Object.hasOwn(form.chosen, name), choose: (value: unknown) => form.choose(name, value), hold: (value: unknown) => form.hold(name, value), errors: form.errors.byInput[name] ?? [], refused: form.errors.refused?.input === name ? form.errors.refused.errors : [] }
}

/**
 * The form's values and reads' answers, which `@form` and `@data` read where a block draws: a dialog's, but its secret
 * inputs', else those of the record a create page makes or a record page edits, with the answers of the function reads
 * around it, the shell's or a page's, as `@data`; none elsewhere.
 */
export const useFormScope = () => {
  const flow = useFlowForm()
  const record = useRecordForm()
  // `@data.<name>` reads the function reads around it too, the shell's or a page's, which the form's own of one name hide
  const around = useReadData()
  const item = useContext(ItemFormContext)
  const shown = useMemo(() => (flow && item ? { ...flow.shown, ...itemValues(flow.values, item.prefix) } : flow?.shown), [flow?.shown, flow?.values, item?.prefix])
  const form = flow ? { values: shown, data: flow.data } : record
  return useMemo(() => (form || around ? { ...(form?.values && { form: form.values }), data: { ...around, ...form?.data } } : {}), [form?.values, form?.data, around])
}
