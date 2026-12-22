import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useMenuRight } from './menu-edge'

export type AnchoredAskProps = {
  /** The positioned element it drops from, such as the span around the button that asks. */
  anchor: RefObject<HTMLElement | null>
  title: string
  description?: ReactNode
  /** Its buttons, in a row at its foot. */
  actions: ReactNode
  children?: ReactNode
  onClose: () => void
}

/**
 * A small question over the page, dropped from the button that asks it and aligned to its right edge, as a menu is:
 * it covers what is under it and moves nothing. It closes on Escape and a press outside, takes focus as it opens, once,
 * however often its owner draws again, and gives it back to what held it as it closes.
 */
export const AnchoredAsk = ({ anchor, title, description, actions, children, onClose }: AnchoredAskProps) => {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const place = useMenuRight(true, anchor, panel)
  // The owner's latest onClose, read as it closes, so a new one each time it draws binds nothing again
  const closing = useRef(onClose)
  closing.current = onClose
  // What had the focus when it opened gets it back as it closes
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    return () => before?.focus()
  }, [])
  // The panel takes the focus once it is placed: hidden until then, a browser would not focus it
  const placed = place !== undefined
  useEffect(() => {
    if (placed) panel.current?.focus()
  }, [placed])
  useEffect(() => {
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !(event.target instanceof Node && anchor.current?.contains(event.target))) closing.current()
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [anchor])
  if (!anchor.current) return null
  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="absolute top-full z-30 mt-1 flex w-80 flex-col gap-3 rounded-lg border bg-background p-4 text-left shadow-lg outline-none"
      style={{ right: place?.right ?? 0, ...(place && { maxWidth: place.maxWidth }), visibility: place ? 'visible' : 'hidden' }}
    >
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className="font-semibold">
          {title}
        </h2>
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      {children}
      <div className="flex flex-wrap justify-end gap-2">{actions}</div>
    </div>,
    anchor.current,
  )
}
