import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useResourceClient } from '../../data/api-provider'
import { useDebounced } from '../../lib/use-debounced'
import { checkProblems } from '../create/form-checks'
import type { FormError } from '../dialogs/form-errors'

// A page form's checks (`validate`): an API function its answers are posted to as they change, once typing pauses,
// whose answer's `errors` say what is wrong, by input. A problem shows under its input once that input holds a value,
// every one once the button was pressed; while there is any, the form holds its button.

const isGiven = (value: unknown) => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)

/** The problems to show of those the checks found: those of answered inputs, or all once the button was pressed. */
export const shownProblems = (problems: Readonly<Record<string, string>>, values: Readonly<Record<string, unknown>>, pressed: boolean): FormError[] =>
  Object.entries(problems).flatMap(([field, message]) => (pressed || isGiven(values[field]) ? [{ field, message }] : []))

type FormChecksProps = {
  function: string
  /** The answers as the form holds them, a secret input's left out. */
  values: Readonly<Record<string, unknown>>
  pressed: boolean
  /** Shows the problems under their inputs, as a read's are. */
  show: (errors: FormError[]) => void
  /** Says how many problems there are, which hold the button. */
  onProblems: (count: number) => void
}

/** Checks a page form's answers with its function as they change. Draws nothing. */
export const FormChecks = ({ function: called, values, pressed, show, onProblems }: FormChecksProps) => {
  const client = useResourceClient('')
  const text = useDebounced(JSON.stringify(values), 300)
  const checked = useQuery({ queryKey: ['form-checks', called, text], queryFn: () => client.invoke<unknown>(called, { method: 'POST', body: JSON.parse(text) as Record<string, unknown> }), placeholderData: (previous) => previous, retry: false })
  const problems = checkProblems(checked.data)
  const shown = JSON.stringify(shownProblems(problems, values, pressed))
  const count = Object.keys(problems).length
  useEffect(() => show(JSON.parse(shown) as FormError[]), [shown])
  useEffect(() => onProblems(count), [count])
  return null
}
