import { describe, expect, it } from 'vitest'
import { dotAt, layoutDots } from './spread'

const rows = [
  { id: 1, created_at: '2026-12-01T00:00:00Z', total: '100.00', status: 'draft' },
  { id: 2, created_at: '2026-12-11T00:00:00Z', total: '50.00', status: 'delivered' },
  { id: 3, created_at: null, total: '10.00', status: 'draft' },
]

describe('layoutDots', () => {
  it('places orders by date across and total up, leaving out those without a date', () => {
    expect(layoutDots(rows, { width: 224, height: 124 })).toEqual([
      { key: '1', x: 12, y: 12, status: 'draft' },
      { key: '2', x: 212, y: 62, status: 'delivered' },
    ])
  })
})

describe('dotAt', () => {
  it('finds the nearest dot within reach', () => {
    const dots = layoutDots(rows, { width: 224, height: 124 })
    expect(dotAt(dots, 14, 13)?.key).toBe('1')
    expect(dotAt(dots, 100, 100)).toBeUndefined()
  })
})
