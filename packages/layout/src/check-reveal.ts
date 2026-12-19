import type { ResourceModel } from '@protobase/schema'
import type { LayoutNode } from './node'

/** A `Reveal` names a field or a computed reveal, never both. */
export const revealShapeProblems = ({ props }: LayoutNode): string[] =>
  (props.field === undefined) === (props.reveal === undefined) ? ['takes exactly one of "field" (a sensitive field of the record) and "reveal" (a computed reveal of its resource)'] : []

/** Why a `Reveal` cannot show its secret of a record of `model`: a field that is no sensitive one, or a computed reveal it does not have. */
export const revealProblems = (node: LayoutNode, model: ResourceModel, reveals?: (resource: string) => ReadonlySet<string>): string[] => {
  const { field, reveal } = node.props
  if (typeof field === 'string') {
    const found = Object.hasOwn(model.fields, field) ? model.fields[field]! : undefined
    if (!found) return [`"${field}" is no field of ${model.name}`]
    return found.sensitive ? [] : [`"${field}" is not sensitive, so the record holds its value: show it with a <Field>`]
  }
  if (typeof reveal !== 'string' || !reveals) return []
  return reveals(model.name).has(reveal) ? [] : [`"${reveal}" is no computed reveal of ${model.name}; add it with resource('${model.name}').reveals({ ${reveal}: ... })`]
}
