import { useActionLook } from '../action-look'
import { LineText } from '../../state/state-reads'
import { useState, type ReactNode } from 'react'
import type { ButtonVariant } from '@protobase/layout'
import { Button } from '../../../primitives/button'
import { menuItemClass } from '../../../primitives/menu-item'
import { ResponsiveDialog } from '../../../primitives/responsive-dialog'
import { text } from '../messages'
import { inMenu, MenuItemsProvider, useMenuItems } from './menu-items'
import type { DialogWording } from '../action-wording'

type BlockedActionProps = {
  label: string
  variant: ButtonVariant
  /** Why it cannot run, each once. */
  reasons: string[]
  /** The dialog's title; the label by default. */
  title?: string
  /** The buttons of the actions it offers instead, such as one that asks again. */
  offers?: ReactNode
  className?: string
  /** Names the record in the button's accessible name after its label, where the same button repeats for several records. */
  about?: string
  /**
   * Looks as it does when it may be pressed; its dialog shows Cancel and its own button, disabled, in place of Close,
   * unless it offers other actions, which show beside Close.
   */
  looksEnabled?: boolean
  /** How its block words its dialog: its own button's text and where focus goes as it opens. */
  wording?: DialogWording
}

/**
 * An action an `Action` block's `disable` holds back: drawn disabled, its reasons as its tooltip, but still pressable,
 * to open a dialog that says why, beside the actions it offers instead; in a `Menu`, an item of its list.
 */
export const BlockedAction = ({ label, variant, reasons, title = label, offers, className, about, looksEnabled = false, wording }: BlockedActionProps) => {
  // A held action that offers another way on shows that way beside Close, as one that may not be pressed at all does
  const offered = Array.isArray(offers) ? offers.length > 0 : Boolean(offers)
  const held = looksEnabled && !offered
  const focus = wording?.initialFocus === 'cancel' ? { 'data-autofocus': '' } : {}
  const menu = useMenuItems()
  const look = useActionLook()
  const [open, setOpen] = useState(false)
  const why = reasons.join(' ')
  const labelClass = variant === 'danger' ? 'block font-medium text-danger-text' : 'block font-medium'
  return (
    <>
      {menu ? (
        inMenu(
          menu,
          <button type="button" role="menuitem" {...(!looksEnabled && { 'aria-disabled': 'true' as const })} className={menuItemClass} onClick={() => setOpen(true)}>
            <span className="min-w-0">
              <span className={labelClass}>{label}</span>
              <span className="block text-xs text-muted-foreground">{why}</span>
            </span>
          </button>,
        )
      ) : (
        <Button size={look.size} variant={variant} className={className} {...(!looksEnabled && { 'aria-disabled': 'true' as const })} title={why} aria-label={about === undefined ? undefined : `${label}: ${about}`} onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      {open && (
        // What its dialog holds is no item of the menu it opened from
        <MenuItemsProvider value={undefined}>
          <ResponsiveDialog
            open
            title={title}
            onClose={() => setOpen(false)}
            actions={
              held ? (
                <>
                  <Button onClick={() => setOpen(false)} {...focus}>{text('cancel')}</Button>
                  <Button variant={variant === 'danger' ? 'danger' : 'primary'} disabled>
                    <LineText lines={wording?.submit} fallback={label} />
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={() => setOpen(false)} {...focus}>{text('close')}</Button>
                  {offers}
                </>
              )
            }
          >
            <div className="flex flex-col gap-2 text-sm text-muted-foreground">
              {reasons.map((reason) => (
                <p key={reason}>{reason}</p>
              ))}
            </div>
          </ResponsiveDialog>
        </MenuItemsProvider>
      )}
    </>
  )
}
