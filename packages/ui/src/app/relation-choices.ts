import type { RelationChoicesModel, ResourceModel } from '@protobase/schema'
import { fillFilter, textPlaceholders } from '@protobase/schema/internal'
import { comparedValue } from '../live/field-values'
import { isChosen } from './create/create-values'

/** How a form gives the value it holds for one of its fields, a picked relation as `{ key, label }` or as its key. */
export type FormValue = (field: string) => unknown

/** The values of a form of `model` whose editors hold `draft`, for a picker's filter: a decimal as the API writes it, `12.5`, where a Dutch editor holds `12,5`. */
export const formValueOf = (model: ResourceModel, draft: FormValue): FormValue => (name) => comparedValue(model.fields[name], draft(name))

const formField = (path: string) => path.replace(/^@form\./, '')

const isEmpty = (value: unknown) => value === null || value === undefined || value === ''

/**
 * The filter a relation's picker narrows its records by: the view's `choices` filter with its `{{@form.<field>}}` slots
 * filled from the form, a picked relation by its key; `waiting` while a value it reads is empty, or for choices the
 * caller may not have (`unavailable`), when it offers none.
 */
export const choicesFilter = (choices: RelationChoicesModel | undefined, form: FormValue) => {
  // Choices the caller may not have offer none, as a filter waiting for a value does
  if (choices?.unavailable) return { filter: undefined, waiting: true }
  if (choices?.filter === undefined) return { filter: undefined, waiting: false }
  const value = (path: string) => {
    const held = form(formField(path))
    return isChosen(held) ? held.key : held
  }
  if (textPlaceholders(choices.filter).some((path) => isEmpty(value(path)))) return { filter: undefined, waiting: true }
  return { filter: fillFilter(choices.filter, value), waiting: false }
}

/** Both filters, either alone when the other is missing. */
export const bothFilters = (a: string | undefined, b: string | undefined) => (a === undefined ? b : b === undefined ? a : `(${a}) AND (${b})`)
