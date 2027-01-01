import type { FileTaker } from '@protobase/schema'
import { isFileType, type Question } from './question'

const accepted = { photo: ['image/*'], signature: ['image/png'] } as Record<string, string[]>

/** The name a stored file was uploaded under. */
const nameOf = (uri: string) => new URLSearchParams(uri.slice(uri.indexOf('?') + 1)).get('name') ?? ''

type StoredFile = { file: string; name: string }

/** The `stored` answers as they are sent: each file as the file it is stored as, without its name. */
export const answersAsSent = (questions: readonly Question[], stored: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(stored).map(([key, answer]) => [key, questions.some((question) => question.key === key && isFileType(question.type)) ? (answer as StoredFile).file : answer]))

/**
 * `answers` to the form at `form` with each uploaded file taken, as the file it is stored as and its name. The file a
 * question's `stored` answer holds already is kept when it is given again.
 */
export const takeFiles = async (form: string, questions: readonly Question[], answers: Record<string, unknown>, { stored = {}, takeFile }: { stored?: Record<string, unknown>; takeFile: FileTaker }) => {
  const taken = { ...answers }
  for (const { key, type } of questions) {
    if (!isFileType(type) || !Object.hasOwn(answers, key)) continue
    const kept = stored[key] as StoredFile | undefined
    if (kept && kept.file === answers[key]) {
      taken[key] = kept
      continue
    }
    const file = await takeFile(answers[key], { form, field: 'answers', path: [key], ...(accepted[type] && { accept: accepted[type] }) })
    taken[key] = { file, name: nameOf(file) }
  }
  return taken
}
