import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DataGrid, type ColumnSpec, type GridRow } from '../../data-grid'
import { useTreeGrid } from './tree-grid'

const columns: ColumnSpec[] = [{ id: 'title', header: 'Title', kind: 'text', width: 200, title: true }]
const rows: GridRow[] = [
  { id: '1', task_id: 1, first_parent: null, title: 'Root' },
  { id: '3', task_id: 3, first_parent: { id: 2, name: 'Child' }, title: 'Grandchild' },
  { id: '2', task_id: 2, first_parent: 1, title: 'Child' },
]

const Tree = ({ narrow = false }: { narrow?: boolean }) => {
  const nested = useTreeGrid(rows, columns, { parent: 'first_parent', key: 'task_id' }, narrow)
  const shown = nested.rows!
  return <DataGrid fit columns={nested.columns} source={{ total: shown.length, rowAt: (index) => shown[index]! }} latencyMs={0} selectable={false} rowNumbers={false} />
}

const html = (narrow?: boolean) => renderToStaticMarkup(<Tree narrow={narrow} />)

describe('useTreeGrid', () => {
  it('draws each row under its parent, unfolded, with a fold button on the rows that have rows under them', () => {
    const drawn = html()
    expect(drawn.indexOf('Root')).toBeLessThan(drawn.indexOf('>Child<'))
    expect(drawn.indexOf('>Child<')).toBeLessThan(drawn.indexOf('Grandchild'))
    expect(drawn.match(/aria-expanded="true"/g)).toHaveLength(2)
    expect(drawn).toContain('aria-label="Hide the rows under Root"')
    expect(drawn).not.toContain('Hide the rows under Grandchild')
  })

  it('indents a row by its depth, less at mobile width', () => {
    expect(html()).toContain('padding-left:2.5rem')
    expect(html(true)).toContain('padding-left:1.5rem')
  })
})
