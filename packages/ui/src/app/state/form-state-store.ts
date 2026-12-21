import { useLayoutEffect, useMemo, useState } from 'react'
import { createStateStore } from './state-store'

/** The form's own state that `@form.<state>` reads (`state-paths.ts`). */
export type FormState = {
  filled: boolean
  /** Every input it shows holds an answer, required or not. */
  answered: boolean
  valid: boolean
  dirty: boolean
  sending: boolean
  failed: boolean
  sent: boolean
  /** The words of a refusal that names no input, such as the server's reason a plan change was turned down. */
  error?: string
  errors: Readonly<Record<string, string>>
  /** Whether each input holds an answer, a secret's too, never what it holds. */
  has: Readonly<Record<string, boolean>>
  /** Whether each input passes its own checks, such as Save held while one field is blank, another left to the browser. */
  ok?: Readonly<Record<string, boolean>>
}

/** Whether an answer is one: not empty, nor an empty list. */
export const isAnswer = (value: unknown) => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)

const idleForm: FormState = { filled: true, answered: true, valid: true, dirty: false, sending: false, failed: false, sent: false, errors: {}, has: {} }

// The same state as `current` keeps its identity, so a reader of it, which compares by identity, draws nothing again
const sameState = (current: FormState, next: FormState) =>
  (Object.keys({ ...current, ...next }) as Array<keyof FormState>).every((key) => (key === 'errors' || key === 'has' || key === 'ok' ? JSON.stringify(current[key]) === JSON.stringify(next[key]) : current[key] === next[key]))

/**
 * A form's store of its own state, `state` as it draws now: its readers, `@form.valid` and the like, draw again when
 * the value they read changes, not on every key typed. Returns the stores to put around the form.
 */
export const useFormStateStore = (state: FormState) => {
  const [store] = useState(() => createStateStore<FormState>(idleForm))
  useLayoutEffect(() => {
    if (!sameState(store.current(), state)) store.set(state)
  })
  return useMemo(() => ({ form: store }), [store])
}
