import { useLayoutEffect, useMemo, useState } from 'react'
import { createStateStore } from './state-store'

/** The form's own state that `@form.<state>` reads (`state-paths.ts`). */
export type FormState = { filled: boolean; valid: boolean; dirty: boolean; sending: boolean; failed: boolean; sent: boolean; errors: Readonly<Record<string, string>> }

const idleForm: FormState = { filled: true, valid: true, dirty: false, sending: false, failed: false, sent: false, errors: {} }

// The same state as `current` keeps its identity, so a reader of it, which compares by identity, draws nothing again
const sameState = (current: FormState, next: FormState) =>
  (Object.keys(next) as Array<keyof FormState>).every((key) => (key === 'errors' ? JSON.stringify(current.errors) === JSON.stringify(next.errors) : current[key] === next[key]))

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
