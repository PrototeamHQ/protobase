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
  section: 'Section heading',
} as const

export type QuestionType = keyof typeof questionTypeLabels

export const questionTypes = Object.keys(questionTypeLabels) as [QuestionType, ...QuestionType[]]

/** The types whose answer is a file, which only people who sign in give. */
export const isFileType = (type: string) => type === 'photo' || type === 'file' || type === 'signature'

/** The answers to another question a question shows for. */
export type ShownWhen = {
  /** The key of that question, which is asked before. */
  question: string
  /** Any of these, as they are stored. */
  answers: Array<string | boolean>
}

/** What the form says under a question for some answers to it: past a limit of a number, or one of `answers`. */
export type Guidance = {
  /** In plain digits, such as `9.5`. */
  above?: string
  below?: string
  /** Any of these, as they are stored. */
  answers?: Array<string | boolean>
  message: string
  /** A PDF to open, as the file is stored, and the text on its button. */
  document?: { file: string; label: string }
  /** A number to call, and the text on its button. */
  call?: { phone: string; label: string }
}

/** One question of a published version, or the heading of a section, which the questions up to the next one are under. */
export type Question = {
  /** What its answers are stored under. It stays the same when the label is reworded. */
  key: string
  label: string
  help?: string
  type: QuestionType
  required: boolean
  /** What a choice offers, in order. */
  choices?: string[]
  /** When it shows; always when omitted. A section hides its questions with it. */
  shown_when?: ShownWhen
  guidance?: Guidance[]
}

/** The questions without the headings between them. */
export const askedOf = (questions: readonly Question[]) => questions.filter(({ type }) => type !== 'section')
