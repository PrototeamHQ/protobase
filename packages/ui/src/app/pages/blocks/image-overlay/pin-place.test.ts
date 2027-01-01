import { describe, expect, it } from 'vitest'
import { fieldsPlace, numberPlace } from './pin-place'

describe('the place of a pin', () => {
  it('has the spot in its middle', () => {
    expect(numberPlace({ x: 0.5, y: 0.25 })).toEqual({ left: '50%', top: '25%', transform: 'translate(-50%, calc(-50% + 0px))' })
    expect(fieldsPlace({ x: 0.5, y: 0.75, width: 0.5 })).toEqual({ left: '25%', width: '50%', top: '75%', transform: 'translateY(calc(-50% + 0px))' })
  })

  it('stays on the picture at its edges', () => {
    expect(numberPlace({ x: 0, y: 1 }).transform).toBe('translate(0%, calc(-100% + 0px))')
    expect(fieldsPlace({ x: 0, y: 0, width: 0.5 })).toMatchObject({ left: '0%', transform: 'translateY(calc(0% + 0px))' })
    expect(fieldsPlace({ x: 1, y: 1, width: 0.5 })).toMatchObject({ left: '50%', transform: 'translateY(calc(-100% + 0px))' })
  })
})
