import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pinsOf, type ImageOverlayProps, type LayoutNode } from '@protobase/layout'
import { useElementWidth } from '../../../../focus-page/use-element-width'
import { cn } from '../../../../lib/cn'
import { useRecordForm } from '../../../create/record-form'
import { propsOf, type BlockProps } from '../block-props'
import { OverlayContext, type Overlay } from './overlay-context'

// The narrowest picture, in CSS pixels, whose fields sit on it with room to type
const inlineFrom = 520

/**
 * A picture with what its `Pin`s hold on it, where it is drawn wide enough, or else numbers to press. A form sent with
 * a field to put right behind a number opens that one, unless a field above the picture comes first.
 */
export const ImageOverlayBlock = ({ node, children, className }: BlockProps) => {
  const { src, alt, narrow = 'pins' } = propsOf<ImageOverlayProps>(node)
  const form = useRecordForm()
  const frame = useRef<HTMLDivElement>(null)
  const [measure, width] = useElementWidth()
  const [showing, setShowing] = useState<ReadonlySet<LayoutNode>>(new Set())
  const [open, setOpen] = useState<LayoutNode>()
  const show = useCallback((pin: LayoutNode) => {
    setShowing((known) => new Set(known).add(pin))
    return () => {
      setShowing((known) => new Set([...known].filter((other) => other !== pin)))
      setOpen((current) => (current === pin ? undefined : current))
    }
  }, [])
  const pins = useMemo(() => pinsOf(node).filter((pin) => showing.has(pin)), [node, showing])
  const inline = narrow === 'inline' || width >= inlineFrom
  const overlay: Overlay = { src, inline, pins, ...(open && { open }), setOpen, show }
  useEffect(() => {
    const first = form?.refusals ? frame.current?.closest('form')?.querySelector('[aria-invalid="true"]') : undefined
    if (inline || !first || !frame.current!.contains(first)) return
    setOpen(pins.find((pin) => first.closest('[data-pin]')?.getAttribute('data-pin') === String(pins.indexOf(pin))))
  }, [form?.refusals])
  return (
    <div ref={measure} className={cn('min-w-0', className)}>
      <div ref={frame} className="relative">
        <img src={src} alt={alt} className="block h-auto w-full rounded-md" />
        <OverlayContext.Provider value={overlay}>{children}</OverlayContext.Provider>
      </div>
    </div>
  )
}
