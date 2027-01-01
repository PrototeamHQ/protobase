import { useRef, useState } from 'react'
import { Button } from '../primitives/button'
import { Dialog } from '../primitives/dialog'
import { text } from './messages'
import { useCodeScanner } from './use-code-scanner'

const problems = { blocked: 'blocked', none: 'noCamera', failed: 'failed' } as const

// The camera's picture with `status` under it, or why there is none
const Camera = ({ onCode, status }: { onCode: (code: string) => void; status: string }) => {
  const video = useRef<HTMLVideoElement>(null)
  const state = useCodeScanner(video, onCode)
  if (state === 'blocked' || state === 'none' || state === 'failed') return <p role="alert">{text(problems[state])}</p>
  return (
    <>
      <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
        <video ref={video} autoPlay muted playsInline aria-label={text('picture')} data-scanner={state} className="size-full object-cover" />
        <div aria-hidden className="absolute inset-x-[10%] inset-y-[28%] rounded-lg border-2 border-white/90" />
      </div>
      <p role="status" className="mt-3 text-center text-muted-foreground">
        {status}
      </p>
    </>
  )
}

export type ScanDialogProps = {
  /** Called for each code held before the camera. */
  onCode: (code: string) => void
  onClose: () => void
  /** Stays open for the next code, until *Done*, and says how many it has read; otherwise the first code closes it. */
  several?: boolean
}

/**
 * The camera over what the person was doing, which reads the code held before it. A modal on a phone too: a sheet becomes a
 * modal as the phone is turned, which would start the camera again and count the code before it twice.
 */
export const ScanDialog = ({ onCode, onClose, several = false }: ScanDialogProps) => {
  const [codes, setCodes] = useState<string[]>([])
  const closed = useRef(false)
  const read = (code: string) => {
    // One picture can hold several codes, and the first is the one aimed at
    if (closed.current) return
    onCode(code)
    if (!several) {
      closed.current = true
      return onClose()
    }
    navigator.vibrate?.(60)
    setCodes((before) => [...before, code])
  }
  const last = codes.at(-1)
  return (
    <Dialog
      title={text('title')}
      onClose={onClose}
      actions={
        <Button type="button" variant={codes.length > 0 ? 'primary' : 'secondary'} onClick={onClose}>
          {text(codes.length > 0 ? 'done' : 'cancel')}
        </Button>
      }
    >
      <Camera onCode={read} status={last === undefined ? text('hold') : text('read', { count: codes.length, code: last })} />
    </Dialog>
  )
}
