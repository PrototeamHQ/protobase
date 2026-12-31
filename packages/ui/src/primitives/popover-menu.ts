import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { menuMaxWidth, menuRightEdge, viewportGap as gap } from './menu-edge'

/**
 * Below the button, or above it when the viewport has no room underneath, and the other way round with `above`; across, by `menuRightEdge`. `width` is where
 * a fixed element's `right` counts from.
 */
const placeMenu = (button: DOMRect, menu: { width: number; height: number }, width: number, above: boolean) => {
  const under = button.bottom + gap
  const over = button.top - gap - menu.height
  const goesOver = above ? over >= gap : under + menu.height > window.innerHeight - gap
  const top = goesOver ? Math.max(gap, over) : under
  return { top, right: width - menuRightEdge(button.right, menu.width, width) }
}

/**
 * A menu opened by a button and drawn fixed, portalled to the body, under or over the button: it closes on a click
 * outside, Escape, and a scroll or resize, which would move the button away from it; a scroll inside the menu keeps it.
 * `place` is undefined until the menu is measured, so it is drawn hidden for that first frame. The menu is a `ul` unless
 * `T` names another element, such as a panel's `div`. A change of `content` measures it again, for a menu whose items
 * are drawn into it after it opens. `above` keeps what is under the button in sight, such as the field a menu changes.
 */
export const usePopoverMenu = <T extends HTMLElement = HTMLUListElement>(content?: unknown, above = false) => {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<{ top: number; right: number; maxWidth: number }>()
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<T>(null)

  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) {
      setPlace(undefined)
      return
    }
    // Where `right: 0` puts the hidden menu: the viewport's right edge without the scrollbar's room, which a stable
    // scrollbar gutter keeps even while the page has no scrollbar, and which the root's clientWidth then leaves out
    menu.current.style.right = '0px'
    // Measured at the width it is drawn with, by `menuMaxWidth`
    const maxWidth = menuMaxWidth(document.documentElement.clientWidth)
    menu.current.style.maxWidth = `${maxWidth}px`
    // The box's exact size: offsetWidth rounds, which can put a fractional-width menu's left edge inside the gap
    const box = menu.current.getBoundingClientRect()
    setPlace({ ...placeMenu(button.current.getBoundingClientRect(), box, box.right, above), maxWidth })
  }, [open, content, above])

  useEffect(() => {
    if (!open) return
    const inside = (target: EventTarget | null) => target instanceof Node && Boolean(button.current?.contains(target) || menu.current?.contains(target))
    const close = (event: Event) => {
      // In a phone's sheet (MenuSurface) the sheet closes it, sliding away, from its dim, its handle or Escape
      if (menu.current?.closest('[aria-modal="true"]')) return
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !inside(event.target)) setOpen(false)
    }
    // A fixed menu would drift away from its button; the menu's own scroll moves nothing
    // In a phone's sheet (MenuSurface) it moves with the sheet, which scrolls it
    const dismiss = (event: Event) => {
      if (menu.current?.closest('[aria-modal="true"]')) return
      if (!inside(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    document.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
      document.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [open])

  return { open, setOpen, place, button, menu }
}
