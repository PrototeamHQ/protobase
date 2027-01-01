import { cn } from '../lib/cn'
import { Button, buttonClass } from '../primitives/button'
import type { RailAction } from '../record-view'

/** One of a list page's actions, which its header draws as a button, or in a menu where there is no room for it. */
export type ListAction = RailAction & {
  /** Stays the same while its name changes, as Reorder's does to Done, so its button stays too and keeps the focus. */
  id: string
  primary?: boolean
  /** Running it opens a dialog. */
  opensDialog?: boolean
  /** On a phone its button is the icon alone, beside the page's title too. */
  iconOnPhone?: boolean
  /** Cuts off a long name on its button, such as one with a person's own words in it. */
  truncated?: boolean
}

/** The size of a phone's icon buttons in a row. */
export const touchButton = 'min-h-11 min-w-11'

/** A list action's button: its icon and name, or with `iconOnly` its icon alone, named for screen readers; `touch` makes it a phone's size. */
export const ListActionButton = ({ action, size, iconOnly = false, touch = false }: { action: ListAction; size?: 'sm' | 'md'; iconOnly?: boolean; touch?: boolean }) => {
  const { name, icon: Icon, primary, checked, opensDialog, truncated, running, onRun, render } = action
  const variant = primary ? 'primary' : 'secondary'
  const icon = <Icon className={cn(touch ? 'size-4' : 'size-3.5', checked && 'text-primary')} />
  if (render) return render({ className: cn(buttonClass({ variant, size }), touch && touchButton), children: <>{icon}{iconOnly ? <span className="sr-only">{name}</span> : name}</> })
  return (
    <Button
      size={size}
      variant={variant}
      className={touch ? touchButton : undefined}
      aria-pressed={checked}
      aria-haspopup={opensDialog ? 'dialog' : undefined}
      aria-disabled={running}
      onClick={() => !running && onRun?.()}
      {...(iconOnly && { 'aria-label': name, title: name })}
    >
      {icon}
      {!iconOnly && (truncated ? <span className="max-w-60 truncate">{name}</span> : name)}
    </Button>
  )
}
