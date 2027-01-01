import { useRef, useState } from 'react'
import { Button } from '../../primitives/button'
import { ResponsiveDialog } from '../../primitives/responsive-dialog'
import { text } from '../messages'
import { SignaturePad } from './signature-pad'
import type { Stroke } from './strokes'

type Props = {
  title: string
  onClose: () => void
  onSigned: (drawing: File) => void
}

/** Asks for a signature over the page, and gives it as a PNG. */
export const SignatureDialog = ({ title, onClose, onSigned }: Props) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Stroke[]>([])
  const [signed, setSigned] = useState(false)
  const [sheet, setSheet] = useState(0)
  const [exporting, setExporting] = useState(false)
  const done = () => {
    setExporting(true)
    canvas.current!.toBlob((drawing) => {
      setExporting(false)
      // Closed meanwhile, there is no sheet left to take the drawing from
      if (drawing && canvas.current) onSigned(new File([drawing], 'signature.png', { type: 'image/png' }))
    }, 'image/png')
  }
  return (
    <ResponsiveDialog
      open
      wide
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button
            disabled={!signed || exporting}
            onClick={() => {
              strokes.current = []
              setSigned(false)
              setSheet(sheet + 1)
            }}
          >
            {text('clearSignature')}
          </Button>
          <Button variant="primary" disabled={!signed} loading={exporting} onClick={done}>{text('signatureDone')}</Button>
        </>
      }
    >
      <SignaturePad key={sheet} label={text('signOnTheSheet')} canvasRef={canvas} strokes={strokes} onSigned={() => setSigned(true)} />
    </ResponsiveDialog>
  )
}
