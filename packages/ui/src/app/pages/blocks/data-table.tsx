import { Fragment } from 'react'
import { isLayoutNode, pointerOf, type DataColumnProps, type LayoutNode } from '@protobase/layout'
import { cn } from '../../../lib/cn'
import { useIsXs } from '../../../lib/use-media-query'
import { useLayoutList } from '../layout-list'
import { useTreeRenderer } from '../tree-renderer'
import { propsOf, type BlockProps } from './block-props'
import { RecordsEach } from './record-repeater'

const columnsOf = (node: LayoutNode) => node.children.filter((child): child is LayoutNode => isLayoutNode(child) && !child.custom && child.type === 'DataColumn')

/**
 * A `DataTable`: the list around it as an HTML table, a row each and a cell of each column's children in it; on a
 * phone, each row a block of its columns' labels over their values, as a table too wide for it would scroll.
 */
export const DataTableBlock = ({ node, at, className }: BlockProps) => {
  const list = useLayoutList()
  const { children: Cell } = useTreeRenderer()
  const xs = useIsXs()
  if (!list) return null
  const columns = columnsOf(node)
  const label = (column: LayoutNode) => String(propsOf<DataColumnProps>(column).label)
  if (xs)
    return (
      <ul className={cn('flex flex-col divide-y divide-border', className)}>
        <RecordsEach wrap={(entry, key) => <li key={key} className="py-2">{entry}</li>}>
          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
            {columns.map((column, index) => (
              <Fragment key={index}>
                <dt className="text-muted-foreground">{label(column)}</dt>
                <dd className="min-w-0">
                  <Cell node={column} {...(at !== undefined && { at: pointerOf(at, 'children', node.children.indexOf(column)) })} />
                </dd>
              </Fragment>
            ))}
          </dl>
        </RecordsEach>
      </ul>
    )
  return (
    <table className={cn('w-full border-collapse text-left', className)}>
      <thead>
        <tr>
          {columns.map((column, index) => (
            <th key={index} scope="col" className="border-b border-border py-2 pr-4 font-medium text-muted-foreground last:pr-0">
              {label(column)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <RecordsEach wrap={(entry, key) => <tr key={key} className="border-b border-border last:border-b-0">{entry}</tr>}>
          {columns.map((column, index) => (
            <td key={index} className="py-2 pr-4 align-middle last:pr-0">
              <Cell node={column} {...(at !== undefined && { at: pointerOf(at, 'children', node.children.indexOf(column)) })} />
            </td>
          ))}
        </RecordsEach>
      </tbody>
    </table>
  )
}

/** A `DataColumn` outside a `DataTable` draws its children once in each row of the list around it, as a `RecordRepeater`. */
export const DataColumnBlock = ({ children }: BlockProps) => <RecordsEach>{children}</RecordsEach>
