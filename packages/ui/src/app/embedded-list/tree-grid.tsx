import { ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { expandedRows, treeKey, treeRows, type TreeRow } from '@protobase/layout'
import type { ColumnSpec, GridRow } from '../../data-grid'
import { cellText } from '../../data-grid/cell-text'
import { cn } from '../../lib/cn'
import { Button } from '../../primitives/button'
import { text } from './messages'

/** A table in tree mode: the field holding each row's parent's key, and the field of a row that key is. */
export type TreeFieldNames = { parent: string; key: string }

// Each level indents its title cell this many rems, up to `deepest` levels, so a deep tree keeps room for its titles
const step = { wide: 1.25, narrow: 0.75 }
const deepest = { wide: 8, narrow: 4 }

type FoldProps = { entry: TreeRow<GridRow>; title: string; open: boolean; narrow: boolean; onToggle: () => void }

// A row with rows under it folds them with a chevron; one without keeps the chevron's room, so titles at a level line up
const Fold = ({ entry, title, open, narrow, onToggle }: FoldProps) => {
  const indent = Math.min(entry.depth, narrow ? deepest.narrow : deepest.wide) * (narrow ? step.narrow : step.wide)
  return (
    <span className="flex shrink-0 items-center" style={{ paddingLeft: `${indent}rem` }}>
      {entry.children > 0 ? (
        <Button
          variant="ghost"
          size="icon"
          aria-expanded={open}
          aria-label={text(open ? 'collapseRow' : 'expandRow', { title })}
          // The row opens its record on a click; this one only folds it
          onClick={(event) => {
            event.stopPropagation()
            onToggle()
          }}
          className="-ml-1.5 mr-0.5 size-6"
        >
          <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} aria-hidden />
        </Button>
      ) : (
        <span aria-hidden className="w-6" />
      )}
    </span>
  )
}

/**
 * A table's rows nested by `tree`, each under its parent, its title column (the `title` one, else the first) indented by
 * the row's depth with a button that folds the rows under it, every row unfolded at first. Without `tree`, the rows and
 * columns as given.
 */
export const useTreeGrid = (rows: readonly GridRow[] | undefined, columns: ColumnSpec[], tree: TreeFieldNames | undefined, narrow: boolean) => {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const nested = useMemo(() => (tree && rows ? treeRows(rows, (row) => row[tree.key], (row) => row[tree.parent]) : undefined), [rows, tree])
  const shown = useMemo(() => (nested && tree ? expandedRows(nested, (row) => row[tree.key], collapsed) : undefined), [nested, tree, collapsed])
  const gridColumns = useMemo(() => {
    if (!tree || !nested) return columns
    const entries = new Map(nested.map((entry) => [entry.row.id, entry]))
    const titleColumn = (columns.find((spec) => spec.title) ?? columns[0])?.id
    const toggle = (key: string) =>
      setCollapsed((was) => {
        const next = new Set(was)
        if (!next.delete(key)) next.add(key)
        return next
      })
    return columns.map((spec) => {
      if (spec.id !== titleColumn) return spec
      const before = (row: GridRow) => {
        const entry = entries.get(row.id)
        const key = treeKey(row[tree.key])
        if (!entry || key === undefined) return null
        const title = cellText(spec, spec.value ? spec.value(row) : row[spec.id]) ?? ''
        return <Fold entry={entry} title={title} open={!collapsed.has(key)} narrow={narrow} onToggle={() => toggle(key)} />
      }
      return { ...spec, before }
    })
  }, [columns, tree, nested, collapsed, narrow])
  return { rows: shown ? shown.map(({ row }) => row) : rows, columns: gridColumns }
}
