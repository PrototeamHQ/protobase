import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImageOverlayProps } from '@protobase/layout'
import { useElementWidth } from '../../../../focus-page/use-element-width'
import { cn } from '../../../../lib/cn'
import { useRecordForm } from '../../../create/record-form'
import { propsOf, type BlockProps } from '../block-props'
import { OverlayContext, type Overlay } from './overlay-context'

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
  const [pins, setPins] = useState<readonly string[]>([])
  const [open, setOpen] = useState<string>()
  // The page holds the numbers in the order the layout writes their pins, also two at one spot
  const recount = useCallback(() => {
    const shown = [...(frame.current?.querySelectorAll<HTMLElement>('[data-pin-number]') ?? [])].map((button) => button.dataset.pinNumber!)
    setPins(shown)
    setOpen((current) => (current !== undefined && shown.includes(current) ? current : undefined))
  }, [])
  const place = failed === src ? 'stacked' : narrow === 'inline' || width >= inlineFrom ? 'picture' : 'numbers'
  const overlay: Overlay = { src, place, pins, ...(open !== undefined && { open }), setOpen, recount }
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
