import { isFileType, type Question } from './question'

/** What keeps anyone from filling in a form with these questions, if anything: a visitor without an account uploads nothing. */
export const publicProblem = (questions: ReadonlyArray<Pick<Question, 'label' | 'type'>>) => {
  const asked = questions.find(({ type }) => isFileType(type))
  return asked && `Only people who sign in can add a photo, a file or a signature, and "${asked.label}" asks for one`
}
