import { Check } from 'lucide-react'
import { useEffect, useId, type CSSProperties, type ReactNode } from 'react'
import type { PinProps } from '@protobase/layout'
import { cn } from '../../../../lib/cn'
import { useAdminMeta } from '../../../meta-gate'
import { useCreateSession } from '../../../create/create-session'
import { Problem } from '../../problem'
import { propsOf, type BlockProps } from '../block-props'
import { useOverlay } from './overlay-context'
import { usePinAnswer } from './pin-answer'
import { PinPanel } from './pin-panel'
import { fieldsPlace, numberPlace } from './pin-place'
import { text } from './messages'

// Types whose value reads as it was typed
const plainTypes = new Set(['text', 'integer', 'bigint', 'decimal'])

/** A spot on the picture around it: what it holds, in its place, or a number that opens it and then shows what was given. */
export const PinBlock = ({ node, children }: BlockProps) => {
  const overlay = useOverlay()
  const { x, y, width, label } = propsOf<PinProps>(node)
  // A `<Trans>` is its text by the time a block draws
  const name = typeof label === 'string' ? label : ''
  const pin = useId()
  if (!overlay) return <Problem>{text('outsidePicture')}</Problem>
  if (overlay.place === 'stacked') return <>{children}</>
  if (overlay.place === 'picture') {
    return (
      <div style={fieldsPlace({ x, y, width })} className="absolute rounded-md border bg-background p-2 shadow-sm">
        {children}
      </div>
    )
  }
  const index = overlay.pins.indexOf(pin)
  return (
    <>
      <PinButton node={node} pin={pin} at={numberPlace({ x, y })} name={name} number={index + 1} onOpen={() => overlay.setOpen(pin)} recount={overlay.recount} />
      {/* Drawn while it is closed too, so what it asks holds as the form is sent */}
      {overlay.open === pin ? <PinPanel spot={{ x, y, width }} name={name} index={index}>{children}</PinPanel> : <div hidden data-pin={pin}>{children as ReactNode}</div>}
    </>
  )
}

const PinButton = ({ node, pin, at, name, number, onOpen, recount }: { node: BlockProps['node']; pin: string; at: CSSProperties; name: string; number: number; onOpen: () => void; recount: () => void }) => {
  useEffect(() => {
    recount()
    return recount
  }, [recount])
  const { resources } = useAdminMeta()
  const session = useCreateSession()
  const fields = session && resources[session.resource]?.fields
  const { given, refused, value } = usePinAnswer(node, (field) => plainTypes.has(fields?.[field]?.type ?? '') && !fields?.[field]?.sensitive)
  return (
    <button
      type="button"
      data-pin-number={pin}
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={text(refused ? 'pinRefused' : given ? 'pinGiven' : 'pin', { number, name })}
      style={at}
      className="absolute flex min-h-11 min-w-11 items-center justify-center"
    >
      <span className={cn('inline-flex h-7 min-w-7 max-w-32 items-center justify-center rounded-full border-2 border-background px-1.5 text-sm font-semibold shadow-sm', refused ? 'bg-danger text-primary-foreground' : given ? 'bg-success-soft text-success-text' : 'bg-primary text-primary-foreground')}>
        {given && !refused ? value === undefined ? <Check className="size-4" aria-hidden /> : <span className="truncate">{value}</span> : number}
      </span>
    </button>
  )
}
