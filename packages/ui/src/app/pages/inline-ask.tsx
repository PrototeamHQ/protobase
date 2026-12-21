import { useEffect, useRef, type ReactNode } from 'react'

/**
 * A question asked in the place of the button that asked it, as part of the page rather than over it: its title, the
 * line under it, what it holds and its buttons in a row. It takes the focus as it shows, so a keyboard goes on from it,
 * and Esc says no.
 */
export const InlineAsk = ({ title, description, onClose, actions, children }: { title: string; description?: ReactNode; onClose: () => void; actions: ReactNode; children?: ReactNode }) => {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])
  return (
    <div
      ref={box}
      role="group"
      aria-label={title}
      tabIndex={-1}
      className="flex flex-col gap-2 rounded-md border border-border p-3 outline-none"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
    >
      <p className="font-medium">{title}</p>
      {description && <p className="text-muted-foreground">{description}</p>}
      {children}
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  )
}
