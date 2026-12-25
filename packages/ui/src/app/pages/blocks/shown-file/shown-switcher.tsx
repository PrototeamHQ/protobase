import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import type { AppAddress } from '@protobase/schema'
import { cn } from '../../../../lib/cn'
import { Button, buttonClass } from '../../../../primitives/button'
import { menuItemClass } from '../../../../primitives/menu-item'
import { MenuSurface } from '../../../../primitives/menu-surface'
import { usePopoverMenu } from '../../../../primitives/popover-menu'
import { AppLink } from '../../../use-app-address'
import { text } from './messages'

/** A record a `ShownFile` can show, as its switcher names it. */
export type ShownEntry = { key: string; name: string; detail?: string }

const itemText = (entry: ShownEntry, index: number) => (entry.detail ? text('itemWith', { index: index + 1, name: entry.name, detail: entry.detail }) : text('item', { index: index + 1, name: entry.name }))

// Previous or Next: a link to that record, or a disabled button at the end of the list
const Step = ({ to, label, icon }: { to: AppAddress | undefined; label: string; icon: React.ReactNode }) =>
  to ? (
    <AppLink to={to} replace aria-label={label} title={label} className={buttonClass({ variant: 'ghost', size: 'sm' })}>
      {icon}
    </AppLink>
  ) : (
    <Button variant="ghost" size="sm" aria-label={label} disabled>
      {icon}
    </Button>
  )

/**
 * Moving between the records a `ShownFile` shows: Previous and Next in order, without wrapping, and a menu of every one
 * with its detail, each a real link to the address that shows it, which the browser previews, copies and opens.
 */
export const ShownSwitcher = ({ entries, index, to }: { entries: readonly ShownEntry[]; index: number; to: (key: string) => AppAddress }) => {
  const { open, setOpen, place, button, menu } = usePopoverMenu()
  const position = text('position', { index: index + 1, count: entries.length })
  const at = (other: number) => (other >= 0 && other < entries.length ? to(entries[other]!.key) : undefined)
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Step to={at(index - 1)} label={text('previous')} icon={<ChevronLeft className="size-4" aria-hidden />} />
      <Button ref={button} variant="ghost" size="sm" className="min-w-0 shrink!" aria-haspopup="menu" aria-expanded={open} title={entries[index]?.name} onClick={() => setOpen(!open)}>
        <span className="min-w-0 truncate">{`${position} · ${entries[index]?.name ?? ''}`}</span>
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </Button>
      <Step to={at(index + 1)} label={text('next')} icon={<ChevronRight className="size-4" aria-hidden />} />
      <MenuSurface
        open={open}
        title={position}
        onClose={() => setOpen(false)}
        menu={
          <ul ref={menu} role="menu" aria-label={position} style={place ?? { visibility: 'hidden' }} className="fixed z-50 max-h-[calc(100dvh-1rem)] min-w-48 overflow-y-auto rounded-md border bg-background py-1 shadow-pop">
            {entries.map((entry, at) => (
              <li key={entry.key} role="none">
                <AppLink to={to(entry.key)} replace role="menuitem" aria-current={at === index ? 'true' : undefined} className={cn(menuItemClass, at === index && 'font-medium')} onClick={() => setOpen(false)}>
                  {itemText(entry, at)}
                </AppLink>
              </li>
            ))}
          </ul>
        }
      />
    </div>
  )
}
