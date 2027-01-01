import { expect, it } from 'vitest'
import { drawStroke, fitStrokes, type Stroke } from './strokes'

const drawn = (stroke: Stroke) => {
  const lines: string[] = []
  const log = (name: string) => (...at: number[]) => void lines.push([name, ...at].join(' '))
  drawStroke({ beginPath: log('begin'), moveTo: log('move'), lineTo: log('line'), quadraticCurveTo: log('curve'), stroke: log('stroke') }, stroke)
  return lines
}

it('bends the line at each point passed and ends it at the last', () => {
  expect(drawn([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }])).toEqual(['begin', 'move 0 0', 'curve 10 0 15 5', 'line 20 10', 'stroke'])
})

it('makes a tap a dot, and nothing of no points', () => {
  expect(drawn([{ x: 5, y: 5 }])).toEqual(['begin', 'move 5 5', 'line 5.1 5', 'stroke'])
  expect(drawn([])).toEqual([])
})

it('makes strokes narrower in proportion where they reach past the sheet, and leaves the others', () => {
  const strokes = [[{ x: 100, y: 40 }], [{ x: 400, y: 80 }]]
  expect(fitStrokes(strokes, 200)).toEqual([[{ x: 50, y: 20 }], [{ x: 200, y: 40 }]])
  expect(fitStrokes(strokes, 400)).toEqual(strokes)
  expect(fitStrokes([], 200)).toEqual([])
})
