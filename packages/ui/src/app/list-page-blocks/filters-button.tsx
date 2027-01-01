import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { FilterPanel } from '../../filter-panel'
import { Button } from '../../primitives/button'
import { Sheet } from '../../primitives/sheet'
import { touchButton } from '../list-action-button'
import { text } from '../list-messages'
import { useListPage } from './list-page-context'

/** A phone's Filters button, which opens the filters in a sheet; with `compact` its icon and how many are active alone. */
export const FiltersButton = ({ compact = false }: { compact?: boolean }) => {
  const { filters, placed, sort, activeCount } = useListPage()
  const [open, setOpen] = useState(false)
  const label = activeCount > 0 ? text('filtersCount', { count: activeCount }) : text('filters')
  return (
    <>
      <Button className={compact ? touchButton : 'min-h-11'} onClick={() => setOpen(true)} aria-haspopup="dialog" {...(compact && { 'aria-label': label, title: label })}>
        <SlidersHorizontal className={compact ? 'size-4' : 'size-3.5'} />
        {compact ? activeCount > 0 && activeCount : label}
      </Button>
      <Sheet title={text('filters')} open={open} onClose={() => setOpen(false)}>
        <FilterPanel {...filters} layout="panel" fullWidth leading={placed.has('SortMenu') ? undefined : sort.sheet} />
      </Sheet>
    </>
  )
}
