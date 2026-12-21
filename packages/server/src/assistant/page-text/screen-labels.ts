import type { TextFieldLabels } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'

/** A resource's fields as its view labels them and their enum values, which a screen's text reads them with. */
export const screenLabels = (model: ResourceModel, view: ViewModel | undefined): Record<string, TextFieldLabels> =>
  Object.fromEntries(
    Object.keys(model.fields).map((name) => {
      const hint = view?.fields[name]
      return [name, { label: hint?.label ?? name, ...(hint?.valueLabels && { valueLabels: hint.valueLabels }) }]
    }),
  )

/** Columns of a table's text, each under its label. */
export const screenColumns = (names: readonly string[], labels: Record<string, TextFieldLabels>) =>
  names.map((name) => ({ name, label: labels[name]?.label ?? name, ...(labels[name]?.valueLabels && { valueLabels: labels[name].valueLabels }) }))
