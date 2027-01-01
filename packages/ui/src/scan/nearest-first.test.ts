import { expect, it } from 'vitest'
import { nearestFirst } from './nearest-first'

const at = (rawValue: string, x: number, y: number) => ({ rawValue, format: 'code_128', boundingBox: { x, y, width: 20, height: 10 } })

it('puts the code the camera is aimed at before the others of a type plate', () => {
  expect(nearestFirst([at('model', 0, 0), at('serial', 310, 235), at('date', 600, 400)], { width: 640, height: 480 }).map(({ rawValue }) => rawValue)).toEqual(['serial', 'date', 'model'])
})
