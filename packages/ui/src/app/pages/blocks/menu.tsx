import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import type { MenuProps } from '@protobase/layout'
import { Button } from '../../../primitives/button'
import { MenuSurface } from '../../../primitives/menu-surface'
import { usePopoverMenu } from '../../../primitives/popover-menu'
import { propsOf, type BlockProps } from './block-props'
import { MenuItemsProvider } from './menu-items'

/**
 * A button that opens its `Link`s and `Action`s as a menu beside it, or in the sheet that rises from the bottom on a
 * phone. Its children stay where the tree has them, each drawing only its item into the open menu's list, so an
 * action's dialog stays open after the menu closes.
 */
export const MenuBlock = ({ node, children, className }: BlockProps) => {
  const { label, variant = 'secondary' } = propsOf<MenuProps>(node)
  const shown = String(label)
  const [list, setList] = useState<HTMLUListElement | null>(null)
  // Measured again once its items are drawn into it, as they are only after it opens
  const { open, setOpen, place, button, menu } = usePopoverMenu(list)
  const attach = (element: HTMLUListElement | null) => {
    menu.current = element
    setList(element)
  }
  return (
    <>
      <Button ref={button} size="sm" variant={variant} className={className} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {shown}
        <ChevronDown className="size-3.5" aria-hidden />
      </Button>
      {/* A menu taller than the screen scrolls inside, since it floats over the page, as the record's "…" menu does */}
      <MenuSurface
        open={open}
        title={shown}
        onClose={() => setOpen(false)}
        menu={<ul ref={attach} role="menu" aria-label={shown} style={place ?? { visibility: 'hidden' }} className="fixed z-50 max-h-[calc(100dvh-1rem)] min-w-48 overflow-y-auto rounded-md border bg-background py-1 shadow-pop" />}
      />
      <MenuItemsProvider value={{ list: open ? list : null, close: () => setOpen(false) }}>{children}</MenuItemsProvider>
    </>
  )
}
