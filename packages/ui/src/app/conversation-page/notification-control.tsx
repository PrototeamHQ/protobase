import { Bell, BellOff, Check } from 'lucide-react'
import { useEffect } from 'react'
import type { NotificationSettingModel, ResourceModel } from '@protobase/schema'
import { cn } from '../../lib/cn'
import { Button } from '../../primitives/button'
import { menuItemClass } from '../../primitives/menu-item'
import { MenuSurface } from '../../primitives/menu-surface'
import { usePopoverMenu } from '../../primitives/popover-menu'
import { Switch } from '../../primitives/switch'
import { useNotificationSetting } from './use-notification-setting'
import { text } from './messages'

type Props = { setting: NotificationSettingModel; owner: ResourceModel; recordKey: string; me: string | undefined }

/**
 * The conversation header's bell: the reader's own notification setting for the record, in a popover beside it, or a
 * sheet at mobile width. It lists the levels, the chosen one checked, and picking one saves it and closes; under them
 * Mute switches the record muted or not, which the bell shows crossed out. Opening it moves the focus to the chosen
 * level, or the first control, and closing it, by a pick or Escape, back to the bell. Nothing for a reader who cannot
 * keep one.
 */
export const NotificationControl = ({ setting, owner, recordKey, me }: Props) => {
  const state = useNotificationSetting({ setting, owner, recordKey, me })
  const { open, setOpen, place, button, menu } = usePopoverMenu<HTMLDivElement>()
  // The popover is hidden until it is placed, and a hidden control takes no focus
  const placed = open && place !== undefined
  useEffect(() => {
    if (!placed) return
    const into = menu.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.current?.querySelector<HTMLElement>('button')
    into?.focus()
  }, [placed])
  useEffect(() => {
    if (!open) return
    // The focused control goes with the popover, which leaves the focus on the page's body unless it moved elsewhere
    return () => {
      if (document.activeElement === document.body || document.activeElement === null) button.current?.focus()
    }
  }, [open])
  if (!state) return null
  const label = state.muted ? text('notificationsMuted') : text('notifications')
  const Icon = state.muted ? BellOff : Bell
  return (
    <>
      <Button ref={button} size="icon" variant="ghost" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} disabled={!state.ready} onClick={() => setOpen(!open)} className="max-md:size-9">
        <Icon className="size-4 max-md:size-5" />
      </Button>
      <MenuSurface
        open={open}
        title={text('notifications')}
        onClose={() => setOpen(false)}
        menu={
          <div ref={menu} role="dialog" aria-label={text('notifications')} style={place ?? { visibility: 'hidden' }} className="fixed z-50 min-w-56 rounded-md border bg-background py-1 shadow-pop">
            {state.levels.length > 0 && (
              <ul role="menu" aria-label={text('notifyMe')}>
                {state.levels.map((option) => (
                  <li key={option.value} role="none">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={option.value === state.level}
                      disabled={state.saving}
                      className={cn(menuItemClass, option.value === state.level && 'font-medium')}
                      onClick={() => {
                        setOpen(false)
                        if (option.value !== state.level) state.setLevel(option.value)
                      }}
                    >
                      <span className="flex-1">{option.label}</span>
                      {option.value === state.level ? <Check className="size-4 text-primary-text" aria-hidden /> : <span className="size-4" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {state.muted !== undefined && (
              <div className={cn('flex items-center gap-2 px-3 py-2.5', state.levels.length > 0 && 'border-t')}>
                <BellOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="flex-1">{text('mute')}</span>
                <Switch checked={state.muted} disabled={state.saving} onChange={state.setMuted} label={text('mute')} />
              </div>
            )}
          </div>
        }
      />
    </>
  )
}
