import type { Styled } from './block-props'
import { defineBlock } from './create-node'
import type { LayoutChildren } from './node'

/**
 * The list around it, such as a function's rows that a `FieldItems` gives, or a `RelatedList`'s records, as a table:
 * a row each, a column for each of its `DataColumn`s, with the table's own column widths and a screen reader's table
 * navigation. On a phone each row is a block of its columns' labels and values.
 */
export type DataTableProps = Styled & { children?: LayoutChildren }

export const DataTable = defineBlock<DataTableProps>('DataTable', false)

/** A column of a `DataTable`: `label` over it, and its children once in each row, as a `RecordRepeater`'s. */
export type DataColumnProps = Styled & { label: string; children?: LayoutChildren }

export const DataColumn = defineBlock<DataColumnProps>('DataColumn', false)
