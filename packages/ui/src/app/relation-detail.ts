import { enumLabel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { bytesText, byteUnitsOf } from '@protobase/layout'
import { formatTag } from '../locale/active-locale'
import { relationLabel } from '../data-grid/cell-text'
import { fieldLabel } from './import/mapping'

// One field of a record a relation picker offers, as its detail line shows it: nothing for an empty or false value
const shownText = (target: ResourceModel, view: ViewModel | undefined, name: string, value: unknown) => {
  if (value === null || value === undefined || value === '' || value === false) return
  const field = target.fields[name]
  const hints = view?.fields[name]
  if (value === true) return fieldLabel(view, name)
  if (field?.type === 'enum') return enumLabel(String(value), hints?.valueLabels)
  if (field?.type === 'relation') return relationLabel(value)
  const units = byteUnitsOf(hints?.format)
  if (units) return bytesText(value, formatTag(), units)
  return String(value)
}

/**
 * The line under an offered record's name that `detail` asks for: those of its fields that hold a value, as the
 * record's view names them, joined by ` · `; a true/false field shows its label while it is true. Empty when none does.
 */
export const relationDetail = (target: ResourceModel, view: ViewModel | undefined, detail: readonly string[], item: Record<string, unknown>) =>
  detail.flatMap((name) => shownText(target, view, name, item[name]) ?? []).join(' · ')
