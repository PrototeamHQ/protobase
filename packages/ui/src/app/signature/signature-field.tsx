import { Signature } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../../lib/cn'
import { FileImage } from '../../live/file-image'
import { shownImage } from '../../live/file-values'
import { Button } from '../../primitives/button'
import { text } from '../messages'
import { SignatureDialog } from './signature-dialog'

type Props = {
  label: string
  value: unknown
  invalid?: boolean
  onSigned: (drawing: File) => void
  /** Takes the signature away, on a field that may be left empty. */
  onRemove?: () => void
}

/** What a field signed on the screen shows: the signature, and the button that asks for it. */
export const SignatureField = ({ label, value, invalid, onSigned, onRemove }: Props) => {
  const [open, setOpen] = useState(false)
  const image = shownImage(value, { width: 480, height: 224 })
  return (
    <div>
      {image ? (
        <div className="flex flex-wrap items-center gap-3">
          <FileImage image={image} className="h-28 max-w-full rounded-md border border-border object-contain" />
          <Button size="sm" onClick={() => setOpen(true)}>{text('signAgain')}</Button>
          {onRemove && <Button size="sm" variant="ghost" onClick={onRemove}>{text('remove')}</Button>}
        </div>
      ) : (
        <div className={cn('flex items-center gap-3 rounded-md border border-dashed px-3 py-2.5 text-muted-foreground', invalid ? 'border-danger' : 'border-border-strong')}>
          <span className="flex-1">{text('notSigned')}</span>
          <Button onClick={() => setOpen(true)}>
            <Signature className="size-4" />
            {text('signHere')}
          </Button>
        </div>
      )}
      {open && (
        <SignatureDialog
          title={label}
          onClose={() => setOpen(false)}
          onSigned={(drawing) => {
            setOpen(false)
            onSigned(drawing)
          }}
        />
      )}
    </div>
  )
}
