import { MoreVertical } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { buttonClass } from '../../primitives/button'
import { ActionMenu } from '../../record-view'
import { ListActionButton, touchButton, type ListAction } from '../list-action-button'
import { fitCount } from './fit-count'

/** The actions as icon buttons in the rest of a phone's row, those without room in a menu after them. */
export const FittingActions = ({ actions }: { actions: ListAction[] }) => {
  const row = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(0)
  const count = actions.length

  useLayoutEffect(() => {
    const element = row.current!
    // Its buttons, the menu's too, are all as wide as its first
    const measure = () => setShown(fitCount({ width: element.clientWidth, button: element.firstElementChild!.getBoundingClientRect().width, gap: parseFloat(getComputedStyle(element).columnGap), count }))
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [count])

  return (
    <div ref={row} className="flex min-w-11 flex-1 items-center gap-2">
      {actions.slice(0, shown).map((action) => <ListActionButton key={action.name} action={action} iconOnly touch />)}
      <ActionMenu actions={actions.slice(shown)} icon={<MoreVertical className="size-4" />} className={cn(buttonClass(), touchButton)} />
    </div>
  )
}
