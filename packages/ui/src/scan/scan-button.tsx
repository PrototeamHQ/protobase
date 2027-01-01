import { ScanBarcode } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../primitives/button'
import { text } from './messages'
import { ScanDialog } from './scan-dialog'

/** Opens the camera over the page to scan a code; see `ScanDialog` for `several`. */
export const ScanButton = ({ onCode, several, disabled }: { onCode: (code: string) => void; several?: boolean; disabled?: boolean }) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="ghost" size="icon" disabled={disabled} onClick={() => setOpen(true)} aria-label={text('scan')} title={text('scan')}>
        <ScanBarcode className="size-4" aria-hidden />
      </Button>
      {open && <ScanDialog onCode={onCode} onClose={() => setOpen(false)} {...(several && { several })} />}
    </>
  )
}
