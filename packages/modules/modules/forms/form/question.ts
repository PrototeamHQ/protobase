/** What a question takes as its answer, by the name its type is stored under. */
export const questionTypeLabels = {
  text: 'Short text',
  long_text: 'Long text',
  number: 'Number',
  yes_no: 'Yes or no',
  date: 'Date',
  choice: 'Choice',
  photo: 'Photo',
  file: 'File',
  signature: 'Signature',
} as const

export type QuestionType = keyof typeof questionTypeLabels

export const questionTypes = Object.keys(questionTypeLabels) as [QuestionType, ...QuestionType[]]

/** The types whose answer is a file, which only people who sign in give. */
export const isFileType = (type: string) => type === 'photo' || type === 'file' || type === 'signature'

/** One question of a published version. */
export type Question = {
  /** What its answers are stored under. It stays the same when the label is reworded. */
  key: string
  label: string
  help?: string
  type: QuestionType
  required: boolean
  /** What a choice offers, in order. */
  choices?: string[]
}
