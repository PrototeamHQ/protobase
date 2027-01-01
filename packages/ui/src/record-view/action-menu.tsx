import type { ReactNode } from 'react'
import { MoreVertical } from 'lucide-react'
import { cn } from '../lib/cn'
import { menuItemClass } from '../primitives/menu-item'
import { usePopoverMenu } from '../primitives/popover-menu'
import { MenuSurface } from '../primitives/menu-surface'
import type { RailAction } from './action-rail'
import { text } from './messages'

// A menu taller than the screen, as long reasons can make it, scrolls inside, since it floats over the page
/**
 * The actions of an action rail as a menu behind a "..." button, as a mobile screen's top bar holds them: each item the
 * rail's, a link where the rail draws one, disabled with its reason when it cannot run. `className` styles the button,
 * which `icon` gives another face, such as a sign the menu is about; `heading` says above the actions what they are for. `above` opens it over
 * the button where there is room, to keep what is under it in sight.
 */
export const ActionMenu = ({ actions, label = text('actions'), icon, heading, above, className }: { actions: RailAction[]; label?: string; icon?: ReactNode; heading?: ReactNode; above?: boolean; className?: string }) => {
  const { open, setOpen, place, button, menu } = usePopoverMenu(undefined, above)
  if (actions.length === 0) return null
  return (
    <>
      <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={className}>
        {icon ?? <MoreVertical className="size-5" />}
      </button>
      <MenuSurface
        open={open}
        title={label}
        onClose={() => setOpen(false)}
        menu={
          <ul ref={menu} role="menu" aria-label={label} style={place ?? { visibility: 'hidden' }} className="fixed z-50 max-h-[calc(100dvh-1rem)] min-w-48 overflow-y-auto rounded-md border bg-background py-1 shadow-pop">
            {heading && <li role="none" data-menu-heading="" className="max-w-80 border-b px-3 pb-2 pt-1.5">{heading}</li>}
            {actions.map(({ name, icon: Icon, onRun, blocked, running, tone, checked, render }) => {
              const children = (
                <>
                  <Icon className={cn('size-4 shrink-0', tone === 'danger' ? 'text-danger-text' : 'text-muted-foreground')} aria-hidden />
                  <span className="min-w-0">
                    <span className={cn('block font-medium', tone === 'danger' && 'text-danger-text')}>{name}</span>
                    {blocked && <span className="block text-xs text-muted-foreground">{blocked}</span>}
                  </span>
                </>
              )
              return (
                <li key={name} role="none" onClick={() => setOpen(false)}>
                  {render && !blocked ? (
                    render({ className: menuItemClass, children, role: 'menuitem' })
                  ) : (
                    <button type="button" role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={checked} onClick={onRun} disabled={Boolean(blocked) || running} title={blocked} className={menuItemClass}>
                      {children}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        }
      />
    </>
  )
}
