import type { ResourceModel } from '@protobase/schema'

// A table in tree mode nests each row under the row its `parent` field points at, by that row's `parentKey` field.

/** A row of a tree: how deep it sits, 0 for a root, and how many rows sit directly under it. */
export type TreeRow<T> = { row: T; depth: number; children: number }

// A relation the reader labelled reads as `{ id, name }`; its key is its id
const keyText = (value: unknown): string | undefined => {
  if (value === null || value === undefined) return
  if (typeof value === 'object' && !Array.isArray(value) && 'id' in value) return keyText((value as { id: unknown }).id)
  return String(value)
}

/**
 * The rows in tree order: each root, then the rows under it, depth first. A root is a row whose parent is none of the
 * rows; siblings keep the order the rows came in, so the read's sort orders them. Rows that only point at each other,
 * a cycle, start at the first of them in that order, and a branch stops where it would come back to a row already shown.
 */
export const treeRows = <T>(rows: readonly T[], keyOf: (row: T) => unknown, parentOf: (row: T) => unknown): TreeRow<T>[] => {
  const keys = new Set(rows.map((row) => keyText(keyOf(row))).filter((key) => key !== undefined))
  const under = new Map<string, T[]>()
  for (const row of rows) {
    const parent = keyText(parentOf(row))
    if (parent === undefined || !keys.has(parent)) continue
    under.set(parent, [...(under.get(parent) ?? []), row])
  }
  const shown = new Set<T>()
  const ordered: TreeRow<T>[] = []
  const visit = (row: T, depth: number) => {
    shown.add(row)
    const entry = { row, depth, children: 0 }
    ordered.push(entry)
    const key = keyText(keyOf(row))
    for (const child of (key === undefined ? undefined : under.get(key)) ?? []) {
      if (shown.has(child)) continue
      entry.children += 1
      visit(child, depth + 1)
    }
  }
  const isRoot = (row: T) => {
    const parent = keyText(parentOf(row))
    return parent === undefined || !keys.has(parent)
  }
  for (const row of rows) if (isRoot(row)) visit(row, 0)
  for (const row of rows) if (!shown.has(row)) visit(row, 0)
  return ordered
}

/** The rows of `tree` a reader sees: none under a row in `collapsed`, by its key as text. */
export const expandedRows = <T>(tree: readonly TreeRow<T>[], keyOf: (row: T) => unknown, collapsed: ReadonlySet<string>): TreeRow<T>[] => {
  const shown: TreeRow<T>[] = []
  let hiddenBelow: number | undefined
  for (const entry of tree) {
    if (hiddenBelow !== undefined && entry.depth > hiddenBelow) continue
    hiddenBelow = undefined
    shown.push(entry)
    const key = keyText(keyOf(entry.row))
    if (entry.children > 0 && key !== undefined && collapsed.has(key)) hiddenBelow = entry.depth
  }
  return shown
}

/** A row's key as `treeRows` compares it, a labelled relation's by its id. */
export const treeKey = keyText

/** The fields a table in tree mode reads of each row: the one naming its parent, and the one its parent's value matches. */
export const treeFields = (props: { parent?: unknown; parentKey?: unknown }, model: ResourceModel | undefined): { parent: string; key: string } | undefined => {
  if (typeof props.parent !== 'string') return
  const key = typeof props.parentKey === 'string' ? props.parentKey : model?.primaryKey.length === 1 ? model.primaryKey[0] : undefined
  return key === undefined ? undefined : { parent: props.parent, key }
}

/** The fields a table's `parent` and `parentKey` name, which its reads ask for beside its columns. */
export const treeFieldNames = (node: { props: Record<string, unknown> }): string[] => [node.props.parent, node.props.parentKey].filter((name): name is string => typeof name === 'string')

/** What a table's `parent` and `parentKey` name that its resource does not have. */
export const treeProblems = (props: { parent?: unknown; parentKey?: unknown }, model: ResourceModel): string[] => {
  const { parent, parentKey } = props
  if (parent === undefined) return parentKey === undefined ? [] : [`"parentKey" names what a row's "parent" holds; set "parent" too, or leave it out`]
  const problems: string[] = []
  for (const [prop, name] of [['parent', parent], ['parentKey', parentKey]] as const) {
    if (typeof name === 'string' && !Object.hasOwn(model.fields, name)) problems.push(`${prop}: unknown field "${name}" on ${model.name}`)
  }
  if (parentKey === undefined && model.primaryKey.length !== 1) {
    problems.push(`parentKey: ${model.name}'s key has several fields (${model.primaryKey.join(', ')}); name the one "parent" holds, such as parentKey: '${model.primaryKey.at(-1)}'`)
  }
  return problems
}
