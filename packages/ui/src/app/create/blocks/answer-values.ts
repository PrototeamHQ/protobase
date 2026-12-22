/** The field values an answer gives the form: its `values`, an object by field, or none. */
export const answerValues = (answer: unknown): Record<string, unknown> => {
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return {}
  const { values } = answer as { values?: unknown }
  return typeof values === 'object' && values !== null && !Array.isArray(values) ? (values as Record<string, unknown>) : {}
}
