export type Point = { x: number; y: number }
export type Stroke = readonly Point[]

/** What a canvas draws a stroke with, as `CanvasRenderingContext2D` does. */
export type Pen = {
  beginPath: () => void
  moveTo: (x: number, y: number) => void
  lineTo: (x: number, y: number) => void
  quadraticCurveTo: (bendX: number, bendY: number, x: number, y: number) => void
  stroke: () => void
}

const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** Strokes made narrower, in proportion, where they reach past `width`, as after turning a phone upright. */
export const fitStrokes = (strokes: readonly Stroke[], width: number): Stroke[] => {
  const reach = Math.max(0, ...strokes.flatMap((stroke) => stroke.map((point) => point.x)))
  if (reach <= width) return [...strokes]
  const scale = width / reach
  return strokes.map((stroke) => stroke.map((point) => ({ x: point.x * scale, y: point.y * scale })))
}

/** Draws a stroke as one smooth line, bending at the points the finger passed; a tap becomes a dot. */
export const drawStroke = (pen: Pen, stroke: Stroke) => {
  const [first, ...rest] = stroke
  if (!first) return
  pen.beginPath()
  pen.moveTo(first.x, first.y)
  if (rest.length === 0) pen.lineTo(first.x + 0.1, first.y)
  rest.forEach((point, index) => {
    const next = rest[index + 1]
    if (!next) return pen.lineTo(point.x, point.y)
    const bend = middle(point, next)
    pen.quadraticCurveTo(point.x, point.y, bend.x, bend.y)
  })
  pen.stroke()
}
