import { useEffect, useRef, type ReactNode } from 'react'
import type { PinProps } from '@protobase/layout'
import { Button } from '../../../../primitives/button'
import { ResponsiveDialog } from '../../../../primitives/responsive-dialog'
import { useOverlay } from './overlay-context'
import { text } from './messages'

type Spot = Pick<PinProps, 'x' | 'y' | 'width'>

/** How much larger than its frame a picture is drawn so the spot fills most of it, at most four times. */
export const zoomOf = ({ width }: Pick<Spot, 'width'>) => Math.min(Math.max(0.8 / Math.max(width, 0.01), 1), 4)

// The part of the picture a spot is on, its middle in the middle
const Closeup = ({ src, spot }: { src: string; spot: Spot }) => (
  <div className="relative h-32 overflow-hidden rounded-md border bg-muted">
    <img src={src} alt="" className="absolute left-1/2 top-1/2 max-w-none" style={{ width: `${zoomOf(spot) * 100}%`, transform: `translate(${-spot.x * 100}%, ${-spot.y * 100}%)` }} />
  </div>
)

/** What a pin holds, over the page, with that part of the picture enlarged and the way to the pin before and after it. */
export const PinPanel = ({ spot, name, index, children }: { spot: Spot; name: string; index: number; children: ReactNode }) => {
  const { src, pins, setOpen } = useOverlay()!
  const fields = useRef<HTMLFormElement>(null)
  const next = pins[index + 1]
  const back = pins[index - 1]
  const close = () => setOpen(undefined)
  // After the dialog took focus for its first button: who opens a pin is there to answer it, or to put an answer right
  useEffect(() => {
    const inputs = [...(fields.current?.querySelectorAll<HTMLElement>(':is(input, textarea, select, button):enabled') ?? [])].filter((input) => input.getClientRects().length > 0)
    const first = inputs.find((input) => input.getAttribute('aria-invalid') === 'true') ?? inputs[0]
    first?.focus()
  }, [])
  return (
    <ResponsiveDialog
      title={text('pinTitle', { number: index + 1, name })}
      open
      onClose={close}
      actions={
        <div className="flex gap-2 [&>*]:min-h-11 [&>*]:flex-1">
          {back && <Button onClick={() => setOpen(back)}>{text('previousPin')}</Button>}
          <Button variant="primary" onClick={() => setOpen(next)}>{text(next ? 'nextPin' : 'donePin')}</Button>
        </div>
      }
    >
      {/* A form of its own, so Enter goes on to the next pin and does not send the form around the picture */}
      <form
        ref={fields}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen(next)
        }}
      >
        <Closeup src={src} spot={spot} />
        {children}
        <button type="submit" hidden />
      </form>
    </ResponsiveDialog>
  )
}
