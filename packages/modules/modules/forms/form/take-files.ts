import type { FileTaker } from '@protobase/schema'
import { isFileType, type Question } from './question'

const accepted = { photo: ['image/*'], signature: ['image/png'] } as Record<string, string[]>

/** The name a stored file was uploaded under. */
const nameOf = (uri: string) => new URLSearchParams(uri.slice(uri.indexOf('?') + 1)).get('name') ?? ''

/** `answers` with each uploaded file taken, as the file it is stored as and its name. */
export const takeFiles = async (questions: readonly Question[], answers: Record<string, unknown>, takeFile: FileTaker) => {
  const taken = { ...answers }
  for (const { key, type } of questions) {
    if (!isFileType(type) || !Object.hasOwn(answers, key)) continue
    const file = await takeFile(answers[key], { field: 'answers', path: [key], ...(accepted[type] && { accept: accepted[type] }) })
    taken[key] = { file, name: nameOf(file) }
  }
  return taken
}
