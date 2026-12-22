import { parseTemplatePath } from '@protobase/schema/internal'
import { diffNotesPlaceProblems } from './diff-notes'
import type { LayoutNode } from './node'
import { innermost, type Scope } from './walk'

// Where the list blocks may sit, checked without the models: a list context reads from the record around it, and a
// RecordRepeater, a Table without `resource` or a Diff's notes draw the list around it.

const name = /^[A-Za-z_][A-Za-z0-9_]*$/

const contexts = 'a RelatedList, LinkedRecords or FieldItems'

/** The props of a `Table` that shape its own read, which the list around it decides instead. */
const ownReadProps = ['filter', 'sort', 'limit', 'display', 'bulk']

const pathProblems = (node: LayoutNode): string[] => {
  const problems: string[] = []
  const { source, target, reference } = node.props
  if (typeof source === 'string' && !parseTemplatePath(source)) problems.push(`"source" is no path; write a field's name, such as task_id, ../id or this.id`)
  if (typeof target === 'string' && !name.test(target)) problems.push(`"target" is a field of ${String(reference)}'s, such as task_id`)
  if (typeof reference === 'string' && !name.test(reference)) problems.push(`"reference" is a resource's name, such as tasks`)
  return problems
}

const tableProblems = (node: LayoutNode, scope: Scope): string[] => {
  if (node.props.resource !== undefined) return []
  if (!scope.list) return [`"resource" is required, or put it inside ${contexts} to draw that list`]
  if (scope.list.items) return [`draws records of a resource, and the items of a FieldItems have none; draw them with a RecordRepeater`]
  return ownReadProps.filter((prop) => node.props[prop] !== undefined).map((prop) => `"${prop}" is the list's around it, which reads for it; set it there, or give the table its own "resource"`)
}

/** Problems of where a list block, a `RecordRepeater` or a `Table` sits and how its paths are written. */
export const listProblems = (node: LayoutNode, scope: Scope): string[] => {
  switch (node.type) {
    case 'RelatedList':
    case 'LinkedRecords':
    case 'FieldItems':
    case 'LinkedRecord': {
      const record = innermost(scope) || scope.root !== undefined ? [] : [`reads its "source" from a record: put it inside a RecordCard, a CardRow or a RecordRepeater`]
      return [...record, ...pathProblems(node)]
    }
    case 'RecordRepeater':
    case 'DataTable':
      return scope.list ? [] : [`draws the list around it: put it inside ${contexts}`]
    case 'Table':
      return tableProblems(node, scope)
    case 'Diff':
      return diffNotesPlaceProblems(node, scope)
    default:
      return []
  }
}
