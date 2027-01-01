import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { FilterPanel } from '../../filter-panel'
import { cn } from '../../lib/cn'
import { Badge } from '../../primitives/badge'
import { Button } from '../../primitives/button'
import { Sheet } from '../../primitives/sheet'
import { touchButton } from '../list-action-button'
import { text } from '../list-messages'
import { useListPage } from './list-page-context'

/** A phone's Filters button, which opens the filters in a sheet; with `compact` its icon alone, how many are active on its corner. */
export const FiltersButton = ({ compact = false }: { compact?: boolean }) => {
  const { filters, placed, sort, activeCount } = useListPage()
  const [open, setOpen] = useState(false)
  const label = activeCount > 0 ? text('filtersCount', { count: activeCount }) : text('filters')
  return (
    <>
      <Button className={compact ? cn(touchButton, 'relative') : 'min-h-11'} onClick={() => setOpen(true)} aria-haspopup="dialog" {...(compact && { 'aria-label': label, title: label })}>
        <SlidersHorizontal className={compact ? 'size-4' : 'size-3.5'} />
        {!compact && label}
        {compact && activeCount > 0 && <Badge tone="blue" dot={false} className="absolute -top-1.5 -right-1.5 min-w-5 justify-center">{activeCount}</Badge>}
      </Button>
      <Sheet title={text('filters')} open={open} onClose={() => setOpen(false)}>
        <FilterPanel {...filters} layout="panel" fullWidth leading={placed.has('SortMenu') ? undefined : sort.sheet} />
      </Sheet>
    </>
  )
}
