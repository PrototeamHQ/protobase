import { X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../../lib/cn'
import { Spinner } from '../../../primitives/spinner'
import { RefreshStatusProvider, type RefreshState } from '../refresh-status'
import { text } from '../messages'

type CornerNoticeProps = { role: 'alert' | 'status'; box: string; icon: ReactNode; title?: string; closesAfter: number; refreshes: number; className?: string; children: ReactNode }

/**
 * A passing notice in the page's corner, as the app's toasts are: a spinner while a `Refresh` inside it reads again, a ×
 * to close it, and gone by itself `closesAfter` seconds after its `Refresh`es end because their `until` held, or after it
 * shows when it holds none. One whose `Refresh` ran out stays, with what that `Refresh` shows then.
 */
export const CornerNotice = ({ role, box, icon, title, closesAfter, refreshes, className, children }: CornerNoticeProps) => {
  const [states, setStates] = useState<ReadonlyMap<string, RefreshState>>(new Map())
  const [closed, setClosed] = useState(false)
  const report = useCallback((id: string, state: RefreshState | undefined) => {
    setStates((current) => {
      if (current.get(id) === state) return current
      const next = new Map(current)
      if (state === undefined) next.delete(id)
      else next.set(id, state)
      return next
    })
  }, [])
  const status = useMemo(() => ({ report }), [report])
  const all = [...states.values()]
  const reading = all.includes('reading')
  // Settled: each of its `refreshes` that end by themselves ended as they should, or it holds none; one that has not
  // drawn yet, such as inside a read still on its way, keeps it waiting
  const settled = refreshes === 0 || (all.length >= refreshes && all.every((state) => state === 'held'))
  useEffect(() => {
    if (!settled || closed) return
    const timer = setTimeout(() => setClosed(true), closesAfter * 1000)
    return () => clearTimeout(timer)
  }, [settled, closed, closesAfter])
  if (closed) return null
  return createPortal(
    <section role={role} className={cn('fixed inset-x-4 bottom-[calc(6rem+var(--pb-safe-bottom))] z-[100] flex gap-2.5 rounded-lg border px-3 py-2 text-sm shadow-pop md:inset-x-auto md:bottom-[calc(1rem+var(--pb-safe-bottom))] md:right-[calc(1rem+var(--pb-safe-right))] md:w-96', box, className)}>
      {reading ? <Spinner className="mt-0.5 shrink-0" /> : icon}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title && <p className="font-medium">{title}</p>}
        <RefreshStatusProvider value={status}>{children}</RefreshStatusProvider>
      </div>
      <button type="button" className="-mr-1 -mt-0.5 self-start rounded p-1 opacity-70 hover:opacity-100" aria-label={text('closeNotice')} onClick={() => setClosed(true)}>
        <X className="size-4" aria-hidden />
      </button>
    </section>,
    document.body,
  )
}
