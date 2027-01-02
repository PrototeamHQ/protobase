import { useEffect, useRef, useState } from 'react'
import type { ImageOverlayProps } from '@protobase/layout'
import { useElementWidth } from '../../../../focus-page/use-element-width'
import { cn } from '../../../../lib/cn'
import { useRecordForm } from '../../../create/record-form'
import { propsOf, type BlockProps } from '../block-props'
import { OverlayContext, type Overlay } from './overlay-context'
import { useSeats } from './use-seats'

// The narrowest picture, in CSS pixels, whose fields sit on it with room to type
const inlineFrom = 520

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
  const { pins, moves, below, seat } = useSeats(frame)
  const [open, setOpen] = useState<string>()
  const place = failed === src ? 'stacked' : narrow === 'inline' || width >= inlineFrom ? 'picture' : 'numbers'
  // One that no longer shows is not open either
  const overlay: Overlay = { src, place, pins, moves, ...(open !== undefined && pins.includes(open) && { open }), setOpen, seat }
  // A phone turned and turned back does not open it again
  useEffect(() => { if (place !== 'numbers') setOpen(undefined) }, [place])
  useEffect(() => {
    const invalid = form?.refusals ? [...(frame.current?.closest('form')?.querySelectorAll('[aria-invalid="true"]') ?? [])] : []
    // One in the step shown, where there is any: the form stays there, and goes to another step only without
    const first = invalid.find((control) => !control.closest('[hidden]:not([data-pin])')) ?? invalid[0]
    if (place !== 'numbers' || !first || !frame.current!.contains(first)) return
    setOpen(first.closest('[data-pin]')?.getAttribute('data-pin') ?? undefined)
  }, [form?.refusals])
  return (
    <div ref={measure} className={cn('min-w-0', className)}>
      <div ref={frame} style={place === 'stacked' ? undefined : { marginBottom: below }} className={place === 'stacked' ? 'flex flex-col gap-4' : 'relative'}>
        {place === 'stacked' ? <p className="text-muted-foreground">{alt}</p> : <img src={src} alt={alt} className="block h-auto w-full rounded-md" onError={() => setFailed(src)} />}
        <OverlayContext.Provider value={overlay}>{children}</OverlayContext.Provider>
      </div>
    </div>
  )
}
