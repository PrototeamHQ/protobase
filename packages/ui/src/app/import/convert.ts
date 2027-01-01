import type { FieldModel, FieldViewModel } from '@protobase/schema'
import { convertCell as convertValue, type ConvertOptions, type SheetCell } from '@protobase/schema/internal'
import { text } from './messages'

export type { ConvertOptions } from '@protobase/schema/internal'

export type Converted = { ok: true; value: unknown } | { ok: false; problem: string }

/** The value a cell gives a field, as the schema package converts it, its problem in the screens' language. */
export const convertCell = (field: FieldModel, hints: FieldViewModel | undefined, cell: SheetCell, options: ConvertOptions): Converted => {
  const converted = convertValue(field, hints, cell, options)
  return converted.ok ? converted : { ok: false, problem: text(converted.problem.id, converted.problem.values) }
}
