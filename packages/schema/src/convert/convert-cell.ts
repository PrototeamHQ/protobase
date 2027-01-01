import { enumLabel } from '../enum-label'
import type { FieldModel, FieldViewModel } from '../model'
import { cellText, isEmptyCell, isSheetDate, isSheetJson, type SheetCell } from './cell'
import { parseNumberText, type DecimalSeparator } from './number-text'

/**
 * How the file writes what is ambiguous in text: the decimal separator of numbers (`1,234.5` or `1.234,5`), and whether
 * a date such as 03/04/2026 starts with the day or the month. ISO dates (2026-04-03) read the same either way.
 */
export type ConvertOptions = {
  decimal: DecimalSeparator
  dateOrder: 'dmy' | 'mdy'
  /** A true or false cell fills a text field as the file shows it (TRUE or FALSE), as in a table made from the file. */
  booleanText?: boolean
  /** The zone of a time that names none; without it the zone of whoever runs the conversion, as a person's browser. */
  zone?: 'UTC'
}

/** Why a cell is no value of its field: the id of a text and the values it names, which whoever shows it words in its language. */
export type ConvertProblem = {
  id: 'notNumber' | 'notWholeNumber' | 'tooLarge' | 'notBoolean' | 'notDate' | 'hasTime' | 'severalValues' | 'notOneOf' | 'notText' | 'emptyRequired' | 'nestedValue'
  values: Record<string, string | boolean>
}

export type Converted = { ok: true; value: unknown } | { ok: false; problem: ConvertProblem }

const ok = (value: unknown): Converted => ({ ok: true, value })
const problem = (id: ConvertProblem['id'], values: ConvertProblem['values'] = {}): Converted => ({ ok: false, problem: { id, values } })
const quoted = (cell: SheetCell) => `“${cellText(cell)}”`

const toNumberText = (cell: SheetCell, options: ConvertOptions) => {
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : undefined
  if (typeof cell === 'string') return parseNumberText(cell, options.decimal)
  return undefined
}

const integerValue = (field: FieldModel, cell: SheetCell, options: ConvertOptions): Converted => {
  const text = toNumberText(cell, options)
  if (text === undefined) return problem('notNumber', { cell: quoted(cell) })
  const [whole, fraction = ''] = text.split('.')
  if (/[1-9]/.test(fraction) || /e/i.test(text)) return problem('notWholeNumber', { cell: quoted(cell) })
  if (field.type === 'bigint') return ok(String(BigInt(whole!)))
  const value = Number(whole)
  return Number.isSafeInteger(value) ? ok(value) : problem('tooLarge', { cell: quoted(cell) })
}

const decimalValue = (cell: SheetCell, options: ConvertOptions): Converted => {
  const text = toNumberText(cell, options)
  return text === undefined ? problem('notNumber', { cell: quoted(cell) }) : ok(text)
}

const trueWords = new Set(['true', 'yes', '1'])
const falseWords = new Set(['false', 'no', '0'])

const booleanValue = (cell: SheetCell): Converted => {
  if (typeof cell === 'boolean') return ok(cell)
  const text = typeof cell === 'string' || typeof cell === 'number' ? String(cell).trim().toLowerCase() : ''
  if (trueWords.has(text)) return ok(true)
  if (falseWords.has(text)) return ok(false)
  return problem('notBoolean', { cell: quoted(cell) })
}

const pad = (value: number) => String(value).padStart(2, '0')

// A calendar date that exists, as YYYY-MM-DD
const calendarDate = (year: number, month: number, day: number) => {
  const at = new Date(Date.UTC(year, month - 1, day))
  if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return undefined
  return `${year}-${pad(month)}-${pad(day)}`
}

type WallTime = { date: string; time?: string; fraction?: string; zone?: string }

const timePattern = '(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:\\.(\\d+))?)?'

// A date and time written as text: ISO (2026-04-03, 2026-04-03T14:30:00+02:00) or day and month in the file's order
// (03/04/2026 14:30), with a four-digit year
const readWallTime = (text: string, order: ConvertOptions['dateOrder']): WallTime | undefined => {
  const iso = new RegExp(`^(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})(?:[T ]${timePattern}(Z|[+-]\\d{2}:?\\d{2})?)?$`).exec(text.trim())
  const local = new RegExp(`^(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4})(?: ${timePattern})?$`).exec(text.trim())
  if (!iso && !local) return undefined
  const [year, month, day] = iso ? [iso[1], iso[2], iso[3]].map(Number) : order === 'dmy' ? [local![3], local![2], local![1]].map(Number) : [local![3], local![1], local![2]].map(Number)
  const date = calendarDate(year!, month!, day!)
  if (!date) return undefined
  const [hours, minutes, seconds = '0', fraction] = (iso ?? local)!.slice(4, 8) as (string | undefined)[]
  if (hours === undefined) return { date }
  if (Number(hours) > 23 || Number(minutes) > 59 || Number(seconds) > 59) return undefined
  return { date, time: `${pad(Number(hours))}:${minutes}:${pad(Number(seconds))}`, fraction, zone: iso?.[8] }
}

const wallTimeOf = (cell: SheetCell, options: ConvertOptions): WallTime | undefined => {
  if (isSheetDate(cell)) {
    const [date, time] = cell.date.split('T')
    return { date: date!, time }
  }
  return typeof cell === 'string' ? readWallTime(cell, options.dateOrder) : undefined
}

const notDate = (cell: SheetCell, options: ConvertOptions) =>
  problem('notDate', { cell: quoted(cell), dayFirst: options.dateOrder === 'dmy' })

const dateValue = (cell: SheetCell, options: ConvertOptions): Converted => {
  const at = wallTimeOf(cell, options)
  if (!at) return notDate(cell, options)
  if (at.time && at.time !== '00:00:00') return problem('hasTime', { cell: quoted(cell) })
  return ok(at.date)
}

// A database keeps a time to the microsecond, and a JavaScript date only to the millisecond
const withFraction = (at: Date, fraction = '') => at.toISOString().replace(/\.\d+Z$/, `.${fraction.slice(0, 6).padEnd(3, '0')}Z`)

// A time without a zone is in the options' zone, else local time, as the person reading the sheet sees it
const timestampValue = (cell: SheetCell, options: ConvertOptions): Converted => {
  const at = wallTimeOf(cell, options)
  if (!at) return notDate(cell, options)
  if (at.zone) {
    const zoned = new Date(`${at.date}T${at.time}${at.zone === 'Z' ? 'Z' : at.zone.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`)
    // No zone is as far off as +99:99.
    return Number.isNaN(zoned.getTime()) ? notDate(cell, options) : ok(withFraction(zoned, at.fraction))
  }
  const [year, month, day] = at.date.split('-').map(Number)
  const [hours, minutes, seconds] = (at.time ?? '00:00:00').split(':').map(Number)
  const time = options.zone === 'UTC' ? new Date(Date.UTC(year!, month! - 1, day!, hours, minutes, seconds)) : new Date(year!, month! - 1, day!, hours, minutes, seconds)
  return ok(withFraction(time, at.fraction))
}

const normalized = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')

const enumValue = (field: FieldModel, hints: FieldViewModel | undefined, cell: SheetCell): Converted => {
  const values = field.enumValues ?? []
  const text = normalized(cellText(cell))
  const matches = values.filter((value) => normalized(value) === text || normalized(enumLabel(value, hints?.valueLabels)) === text)
  if (matches.length === 1) return ok(matches[0])
  if (matches.length > 1) return problem('severalValues', { cell: quoted(cell), values: matches.map((value) => enumLabel(value, hints?.valueLabels)).join(', ') })
  return problem('notOneOf', { cell: quoted(cell), values: values.map((value) => enumLabel(value, hints?.valueLabels)).join(', ') })
}

const textValue = (cell: SheetCell, options: ConvertOptions): Converted =>
  typeof cell === 'boolean' && !options.booleanText ? problem('notText', { cell: quoted(cell) }) : ok(cellText(cell))

// A JSON file's value as it is: a nested object or array, or a string, number or boolean
const jsonValue = (cell: SheetCell): Converted => (isSheetJson(cell) ? ok(cell.json) : ok(cell))

/** Whether a cell can fill the field: a file and a mail sender are made in the app, never read from a cell. */
export const canConvert = ({ type }: FieldModel) => type !== 'file' && type !== 'mail_sender'

/**
 * The value a cell gives a field, as the API takes it, or the problem that keeps it from being one: never a guess, and an
 * empty cell is null, never a default. A relation's cell is the value of the field its records are found by, so it
 * converts as that field (`convertCell(targetField, ...)`).
 */
export const convertCell = (field: FieldModel, hints: FieldViewModel | undefined, cell: SheetCell, options: ConvertOptions): Converted => {
  if (isEmptyCell(cell)) return field.nullable ? ok(null) : problem('emptyRequired')
  if (field.type === 'json') return jsonValue(cell)
  if (isSheetJson(cell)) return problem('nestedValue', { cell: quoted(cell) })
  switch (field.type) {
    case 'integer':
    case 'bigint':
      return integerValue(field, cell, options)
    case 'decimal':
      return decimalValue(cell, options)
    case 'boolean':
      return booleanValue(cell)
    case 'date':
      return dateValue(cell, options)
    case 'timestamp':
      return timestampValue(cell, options)
    case 'enum':
      return enumValue(field, hints, cell)
    case 'text':
    case 'uuid':
    case 'currency':
    case 'country':
      return textValue(cell, options)
    default:
      throw new Error(`Not implemented: converting a value to a ${field.type} field`)
  }
}
