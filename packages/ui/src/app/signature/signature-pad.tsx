import { useEffect, useRef, type PointerEvent, type Ref, type RefObject } from 'react'
import { drawEnd, drawFrom, drawStroke, fitStrokes, type Point, type Stroke } from './strokes'

// A signature is ink on paper in every theme, as it is stored and printed
const paper = '#ffffff'
const ink = '#111827'
const inkWidth = 2.5

type Props = {
  label: string
  canvasRef: Ref<HTMLCanvasElement>
  /** What is drawn so far. Whoever mounts the pad holds it, so it outlasts a sheet that becomes a dialog. */
  strokes: RefObject<Stroke[]>
  /** Called as the first line is drawn. */
  onSigned: () => void
}

/** A white sheet to sign on with a finger, a pen or the mouse. Mount it anew without strokes to clear it. */
export const SignaturePad = ({ label, canvasRef, strokes, onSigned }: Props) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  // The line being drawn and the finger, pen or mouse drawing it; a palm or a second finger beside it draws nothing
  const drawing = useRef<{ pointer: number; stroke: Point[] } | undefined>(undefined)

  useEffect(() => {
    const sheet = canvas.current!
    // A canvas empties as its size changes, such as when the phone is turned, so each size draws the strokes again
    const resized = new ResizeObserver(() => {
      if (sheet.clientWidth === 0 || sheet.clientHeight === 0) return
      const scale = window.devicePixelRatio || 1
      sheet.width = Math.round(sheet.clientWidth * scale)
      sheet.height = Math.round(sheet.clientHeight * scale)
      const pen = sheet.getContext('2d')!
      pen.scale(scale, scale)
      pen.fillStyle = paper
      pen.fillRect(0, 0, sheet.clientWidth, sheet.clientHeight)
      Object.assign(pen, { strokeStyle: ink, lineWidth: inkWidth, lineCap: 'round', lineJoin: 'round' })
      strokes.current = fitStrokes(strokes.current, sheet.clientWidth)
      for (const each of strokes.current) drawStroke(pen, each)
    })
    resized.observe(sheet)
    return () => resized.disconnect()
  }, [strokes])

  const draw = (event: PointerEvent<HTMLCanvasElement>) => {
    if (drawing.current?.pointer !== event.pointerId) return
    const { stroke } = drawing.current
    const from = stroke.length
    const box = event.currentTarget.getBoundingClientRect()
    const passed = event.nativeEvent.getCoalescedEvents?.() ?? []
    for (const each of passed.length > 0 ? passed : [event.nativeEvent]) stroke.push({ x: each.clientX - box.left, y: each.clientY - box.top })
    drawFrom(event.currentTarget.getContext('2d')!, stroke, from)
  }
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (drawing.current || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drawing.current = { pointer: event.pointerId, stroke: [] }
    strokes.current.push(drawing.current.stroke)
    draw(event)
    onSigned()
  }
  const end = (event: PointerEvent<HTMLCanvasElement>) => {
    if (drawing.current?.pointer !== event.pointerId) return
    drawEnd(event.currentTarget.getContext('2d')!, drawing.current.stroke)
    drawing.current = undefined
  }

  return (
    <canvas
      ref={(element) => {
        canvas.current = element
        if (typeof canvasRef === 'function') return canvasRef(element)
        if (canvasRef) canvasRef.current = element
        return
      }}
      role="img"
      aria-label={label}
      className="h-56 w-full touch-none rounded-md border border-border-strong"
      onPointerDown={start}
      onPointerMove={draw}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    />
  )
}
