import { describe, expect, it } from 'vitest'
import { safeStyle } from './safe-style'

describe('safeStyle', () => {
  it('keeps the allowed properties with plain values, colours and quoted font names', () => {
    expect(safeStyle("color: #333; font-family: 'Segoe UI', Arial, sans-serif; FONT-SIZE: 12px")).toBe("color: #333; font-family: 'Segoe UI', Arial, sans-serif; font-size: 12px")
    expect(safeStyle('background-color: rgb(240, 240, 240); border: 1px solid hsla(0, 0%, 50%, .5)')).toBe('background-color: rgb(240, 240, 240); border: 1px solid hsla(0, 0%, 50%, .5)')
  })

  it('keeps a quoted font name that holds the other quote', () => {
    expect(safeStyle(`font-family: "Bob's Font"; color: red`)).toBe(`font-family: "Bob's Font"; color: red`)
    expect(safeStyle(`font-family: "Bob's Font; color: red`)).toBe('color: red')
  })

  it('drops properties that move an element out of its place or load something', () => {
    expect(safeStyle('position: fixed; top: 0; left: 0; z-index: 9999; color: red')).toBe('color: red')
    expect(safeStyle('background: url(https://tracker.example/x.png)')).toBe('')
    expect(safeStyle('behavior: url(x.htc); -moz-binding: url(x.xml)')).toBe('')
  })

  it('drops values with a function other than a colour, an escape, a comment or an unclosed quote', () => {
    expect(safeStyle('color: expression(alert(1))')).toBe('')
    expect(safeStyle('width: calc(100% - 1px)')).toBe('')
    expect(safeStyle('background-color: \\75 rl(x)')).toBe('')
    expect(safeStyle('color: red/**/')).toBe('')
    expect(safeStyle("font-family: 'Arial; color: blue")).toBe('color: blue')
    expect(safeStyle('color: red !important')).toBe('')
  })

  it('is empty without a declaration it keeps', () => {
    expect(safeStyle('')).toBe('')
    expect(safeStyle('color:; nonsense')).toBe('')
  })
})
