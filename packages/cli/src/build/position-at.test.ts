import { expect, it } from 'vitest'
import { positionAt } from './position-at'

it('counts lines and columns from 1, whatever ends a line', () => {
  const code = 'a\nbc\r\nd😀e'
  expect([0, 2, 3, 6, 9].map((offset) => positionAt(code, offset))).toEqual([
    { line: 1, column: 1 }, { line: 2, column: 1 }, { line: 2, column: 2 }, { line: 3, column: 1 }, { line: 3, column: 4 },
  ])
})
