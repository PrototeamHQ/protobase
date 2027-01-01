import { describe, expect, it } from 'vitest'
import { drawEnd, drawFrom, drawStroke, fitStrokes, type Pen, type Stroke } from './strokes'

const drawn = (draw: (pen: Pen) => void) => {
  const lines: string[] = []
  const log = (name: string) => (...at: number[]) => void lines.push([name, ...at].join(' '))
  draw({ beginPath: () => undefined, moveTo: log('move'), lineTo: log('line'), quadraticCurveTo: log('curve'), stroke: () => undefined })
  return lines
}
const bend = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }, { x: 30, y: 10 }]

describe('a stroke', () => {
  it('bends at each point passed and ends at the last', () => {
    expect(drawn((pen) => drawStroke(pen, bend))).toEqual(['move 0 0', 'curve 10 0 15 5', 'curve 20 10 25 10', 'move 25 10', 'line 30 10'])
    expect(drawn((pen) => drawStroke(pen, bend.slice(0, 2)))).toEqual(['move 0 0', 'line 10 0'])
  })

  it('draws only what new points add while the finger moves, which makes the same line', () => {
    const lines = [1, 2, 3, 4].map((length) => drawn((pen) => drawFrom(pen, bend.slice(0, length), length - 1)))
    expect(lines).toEqual([[], [], ['move 0 0', 'curve 10 0 15 5'], ['move 15 5', 'curve 20 10 25 10']])
    expect(drawn((pen) => drawEnd(pen, bend))).toEqual(['move 25 10', 'line 30 10'])
  })

  it('is a dot for a tap, and nothing without points', () => {
    expect(drawn((pen) => drawStroke(pen, [{ x: 5, y: 5 }]))).toEqual(['move 5 5', 'line 5.1 5'])
    expect(drawn((pen) => drawStroke(pen, []))).toEqual([])
  })
})

describe('strokes on another sheet', () => {
  const strokes: Stroke[] = [[{ x: 100, y: 40 }], [{ x: 400, y: 80 }]]

  it('are narrower in proportion where they reach past it, and as they were otherwise', () => {
    expect(fitStrokes(strokes, 200)).toEqual([[{ x: 50, y: 20 }], [{ x: 200, y: 40 }]])
    expect(fitStrokes(strokes, 400)).toEqual(strokes)
    expect(fitStrokes([], 200)).toEqual([])
  })

  it('stay while it has no width, as it is laid out', () => {
    expect(fitStrokes(strokes, 0)).toEqual(strokes)
  })

  it('may hold more points than a call takes arguments', () => {
    expect(fitStrokes([Array.from({ length: 300_000 }, (_, x) => ({ x: x / 1000, y: 0 }))], 1000)[0]).toHaveLength(300_000)
  })
})
