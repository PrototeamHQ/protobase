import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pinsOf, type ImageOverlayProps, type PinProps } from '@protobase/layout'
import { useElementWidth } from '../../../../focus-page/use-element-width'
import { cn } from '../../../../lib/cn'
import { useRecordForm } from '../../../create/record-form'
import { propsOf, type BlockProps } from '../block-props'
import { OverlayContext, type Overlay } from './overlay-context'

type Spot = Pick<PinProps, 'x' | 'y'>

// The narrowest picture, in CSS pixels, whose fields sit on it with room to type
const inlineFrom = 520

const without = <V,>(known: ReadonlyMap<string, V>, pin: string) => new Map([...known].filter(([other]) => other !== pin))

/**
 * A picture with what its `Pin`s hold on it, where it is drawn wide enough, or else numbers to press. A form sent with
 * a field to put right behind a number opens that one, unless a field above the picture comes first. A picture that does
 * not load gives way to what it says, with what the pins hold under it.
 */
export const ImageOverlayBlock = ({ node, children, className }: BlockProps) => {
  const { src, alt, narrow = 'pins' } = propsOf<ImageOverlayProps>(node)
  const form = useRecordForm()
  const frame = useRef<HTMLDivElement>(null)
  const [measure, width] = useElementWidth()
  const [failed, setFailed] = useState<string>()
  const [showing, setShowing] = useState<ReadonlyMap<string, Spot>>(new Map())
  const [open, setOpen] = useState<string>()
  const show = useCallback((pin: string, spot: Spot) => {
    setShowing((known) => new Map(known).set(pin, spot))
    return () => {
      setShowing((known) => without(known, pin))
      setOpen((current) => (current === pin ? undefined : current))
    }
  }, [])
  const pins = useMemo(() => {
    const written = pinsOf(node).map((pin) => propsOf<PinProps>(pin))
    const order = ({ x, y }: Spot) => written.findIndex((pin) => pin.x === x && pin.y === y)
    return [...showing].sort(([, one], [, other]) => order(one) - order(other)).map(([pin]) => pin)
  }, [node, showing])
  const place = failed === src ? 'stacked' : narrow === 'inline' || width >= inlineFrom ? 'picture' : 'numbers'
  const overlay: Overlay = { src, place, pins, ...(open !== undefined && { open }), setOpen, show }
  useEffect(() => {
    const first = form?.refusals ? frame.current?.closest('form')?.querySelector('[aria-invalid="true"]') : undefined
    if (place !== 'numbers' || !first || !frame.current!.contains(first)) return
    setOpen(first.closest('[data-pin]')?.getAttribute('data-pin') ?? undefined)
  }, [form?.refusals])
  return (
    <div ref={measure} className={cn('min-w-0', className)}>
      <div ref={frame} className={place === 'stacked' ? 'flex flex-col gap-4' : 'relative'}>
        {place === 'stacked' ? <p className="text-muted-foreground">{alt}</p> : <img src={src} alt={alt} className="block h-auto w-full rounded-md" onError={() => setFailed(src)} />}
        <OverlayContext.Provider value={overlay}>{children}</OverlayContext.Provider>
      </div>
    </div>
  )
}
