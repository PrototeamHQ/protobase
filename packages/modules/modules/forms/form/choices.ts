/** The choices of a question as its author wrote them, one per line, without empty lines. */
export const choicesIn = (text: string) => text.split('\n').map((line) => line.trim()).filter((line) => line !== '')

/** What is wrong with the choices of a question of this type, if anything. */
export const choicesProblem = (type: string, text: string | null | undefined) => {
  const choices = choicesIn(text ?? '')
  if (type !== 'choice') return choices.length > 0 ? 'Only a question of the type Choice has choices' : undefined
  if (choices.length === 0) return 'Give the choices, one per line'
  const long = choices.find((choice) => choice.length > 500)
  if (long !== undefined) return `"${long.slice(0, 40)}…" is longer than 500 characters`
  const repeated = choices.find((choice, index) => choices.indexOf(choice) !== index)
  return repeated === undefined ? undefined : `"${repeated}" is there twice`
}
