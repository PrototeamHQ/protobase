// A create form's checks (`validate`): an API function the form posts its answers to as they change, whose answer says
// what is wrong, by field, as `{ errors: { name: 'Use letters, digits and -' } }` or as a list of `{ field, message }`.

/** The messages an answer of the form's checks holds, by field; none for an answer that says nothing is wrong. */
export const checkProblems = (answer: unknown): Record<string, string> => {
  const errors = typeof answer === 'object' && answer !== null ? (answer as { errors?: unknown }).errors : undefined
  if (Array.isArray(errors)) {
    return Object.fromEntries(
      errors.flatMap((entry): Array<[string, string]> => {
        const { field, message } = (typeof entry === 'object' && entry !== null ? entry : {}) as { field?: unknown; message?: unknown }
        return typeof field === 'string' && typeof message === 'string' ? [[field, message]] : []
      }),
    )
  }
  if (typeof errors !== 'object' || errors === null) return {}
  return Object.fromEntries(Object.entries(errors).flatMap(([field, message]): Array<[string, string]> => (typeof message === 'string' ? [[field, message]] : [])))
}

/** Whether `count` is a number of records a form makes: whole, from 1 to `max`. */
export const isCountInRange = (count: number, max: number | undefined) => Number.isInteger(count) && count >= 1 && count <= (max ?? Number.POSITIVE_INFINITY)
