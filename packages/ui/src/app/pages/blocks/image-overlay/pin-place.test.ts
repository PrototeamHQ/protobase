import { describe, expect, it } from 'vitest'
import { fieldsPlace, numberPlace } from './pin-place'

describe('the place of a pin', () => {
  it('has the spot in its middle', () => {
    expect(numberPlace({ x: 0.5, y: 0.25 })).toEqual({ left: '50%', top: '25%', transform: 'translate(-50%, -50%)' })
    expect(fieldsPlace({ x: 0.5, y: 0.75, width: 0.5 })).toEqual({ left: '25%', width: '50%', top: '75%', transform: 'translateY(-50%)' })
  })

  it('stays on the picture at its edges', () => {
    expect(numberPlace({ x: 0, y: 1 }).transform).toBe('translate(0%, -100%)')
    expect(fieldsPlace({ x: 0, y: 0, width: 0.5 })).toMatchObject({ left: '0%', transform: 'translateY(0%)' })
    expect(fieldsPlace({ x: 1, y: 1, width: 0.5 })).toMatchObject({ left: '50%', transform: 'translateY(-100%)' })
  })
})
