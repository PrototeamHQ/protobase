import { Check } from 'lucide-react'
import { useEffect, useId, useRef, type ComponentProps, type RefObject } from 'react'
import type { PinProps } from '@protobase/layout'
import { cn } from '../../../../lib/cn'
import { useAdminMeta } from '../../../meta-gate'
import { useCreateSession } from '../../../create/create-session'
import { Problem } from '../../problem'
import { propsOf, type BlockProps } from '../block-props'
import { useOverlay } from './overlay-context'
import { usePinAnswer } from './pin-answer'
import { usePinContents } from './pin-contents'
import { PinPanel } from './pin-panel'
import { fieldsPlace, numberPlace, shareBefore } from './pin-place'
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
  const { slot, contents } = usePinContents(children)
  if (!overlay) return <Problem>{text('outsidePicture')}</Problem>
  const index = overlay.pins.indexOf(pin)
  return (
    <>
      {overlay.place === 'stacked' && slot}
      {overlay.place === 'picture' && (
        <Seat pin={pin} spot={`${x} ${y} ${width}`} className="absolute rounded-md border bg-background p-2 shadow-sm" data-before-y={shareBefore(y)} style={fieldsPlace({ x, y, width }, overlay.moves.get(pin))}>
          {slot}
        </Seat>
      )}
      {overlay.place === 'numbers' && <PinButton node={node} pin={pin} spot={{ x, y }} name={name} number={index + 1} />}
      {/* Drawn while it is closed too, so what it asks holds as the form is sent */}
      {overlay.place === 'numbers' && (overlay.open === pin ? <PinPanel spot={{ x, y, width }} name={name} index={index}>{slot}</PinPanel> : <div hidden data-pin={pin}>{slot}</div>)}
      {contents}
    </>
  )
}

// Tells the picture what a pin draws on it, while it is there, and again when its spot changes, which changes no size
const useSeat = (pin: string, spot: string) => {
  const { seat } = useOverlay()!
  const drawn = useRef<HTMLElement>(null)
  useEffect(() => seat(pin, drawn.current!), [seat, pin, spot])
  return drawn
}

const Seat = ({ pin, spot, ...props }: ComponentProps<'div'> & { pin: string; spot: string; 'data-before-y': number }) => <div ref={useSeat(pin, spot) as RefObject<HTMLDivElement>} {...props} />

const PinButton = ({ node, pin, spot: { x, y }, name, number }: { node: BlockProps['node']; pin: string; spot: Pick<PinProps, 'x' | 'y'>; name: string; number: number }) => {
  const { moves, setOpen } = useOverlay()!
  const drawn = useSeat(pin, `${x} ${y}`) as RefObject<HTMLButtonElement>
  const { resources } = useAdminMeta()
  const session = useCreateSession()
  const fields = session && resources[session.resource]?.fields
  const { given, refused, value } = usePinAnswer(node, (field) => plainTypes.has(fields?.[field]?.type ?? '') && !fields?.[field]?.sensitive)
  return (
    <button
      ref={drawn}
      type="button"
      data-before-x={shareBefore(x)}
      data-before-y={shareBefore(y)}
      onClick={() => setOpen(pin)}
      aria-haspopup="dialog"
      aria-label={text(refused ? 'pinRefused' : value !== undefined ? 'pinValue' : given ? 'pinGiven' : 'pin', { number, name, ...(value !== undefined && { value }) })}
      style={numberPlace({ x, y }, moves.get(pin))}
      className="absolute flex min-h-11 min-w-11 max-w-1/2 items-center justify-center"
    >
      <span className={cn('inline-flex h-7 min-w-7 max-w-[min(8rem,100%)] items-center justify-center rounded-full border-2 border-background px-1.5 text-sm font-semibold shadow-sm', refused ? 'bg-danger text-primary-foreground' : given ? 'bg-success-soft text-success-text' : 'bg-primary text-primary-foreground')}>
        {given && !refused ? value === undefined ? <Check className="size-4" aria-hidden /> : <span className="truncate">{value}</span> : number}
      </span>
    </button>
  )
}
