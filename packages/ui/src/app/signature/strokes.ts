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
  const reach = strokes.flat().reduce((furthest, point) => Math.max(furthest, point.x), 0)
  // A sheet that is not laid out yet has no width to fit
  if (width <= 0 || reach <= width) return [...strokes]
  const scale = width / reach
  return strokes.map((stroke) => stroke.map((point) => ({ x: point.x * scale, y: point.y * scale })))
}

// Where the line is once it has bent at the point before `index`
const reached = (stroke: Stroke, index: number) => (index < 2 ? stroke[0]! : middle(stroke[index - 1]!, stroke[index]!))

/** Draws the part of a stroke that its points from `from` on add: one smooth line that bends at the points passed. */
export const drawFrom = (pen: Pen, stroke: Stroke, from: number) => {
  const first = Math.max(from, 2)
  if (stroke.length <= first) return
  const start = reached(stroke, first - 1)
  pen.beginPath()
  pen.moveTo(start.x, start.y)
  for (let index = first; index < stroke.length; index += 1) {
    const bend = stroke[index - 1]!
    const end = reached(stroke, index)
    pen.quadraticCurveTo(bend.x, bend.y, end.x, end.y)
  }
  pen.stroke()
}

/** Ends a stroke at its last point, which the line that follows the finger stops just before; a tap becomes a dot. */
export const drawEnd = (pen: Pen, stroke: Stroke) => {
  const last = stroke.at(-1)
  if (!last) return
  const start = reached(stroke, stroke.length - 1)
  pen.beginPath()
  pen.moveTo(start.x, start.y)
  pen.lineTo(stroke.length === 1 ? last.x + 0.1 : last.x, last.y)
  pen.stroke()
}

/** Draws a whole stroke. */
export const drawStroke = (pen: Pen, stroke: Stroke) => {
  drawFrom(pen, stroke, 0)
  drawEnd(pen, stroke)
}
