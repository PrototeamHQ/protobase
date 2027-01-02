import type { PinProps } from '@protobase/layout'

// Room for a field's control, whatever width its pin asks
const leastWidth = 'min(12rem, 100%)'

/**
 * How much of what sits at a spot is before it, for a spot at `share` of the picture: half, so the spot is its middle,
 * and less towards the start or more towards the end, so it stays on a picture at least twice its size.
 */
export const shareBefore = (share: number) => (share < 0.25 ? 2 * share : share > 0.75 ? 2 * share - 1 : 0.5)

/** Where the number of a pin goes, `down` pixels further to keep off another. */
export const numberPlace = ({ x, y }: Pick<PinProps, 'x' | 'y'>, down = 0) => ({ left: `${x * 100}%`, top: `${y * 100}%`, transform: `translate(${-shareBefore(x) * 100}%, calc(${-shareBefore(y) * 100}% + ${down}px))` })

/** Where what a pin holds goes on the picture, as wide as it says but never too narrow to use, `down` pixels further to keep off another. */
export const fieldsPlace = ({ x, y, width }: Pick<PinProps, 'x' | 'y' | 'width'>, down = 0) => {
  const wide = `max(${width * 100}%, ${leastWidth})`
  return { left: `clamp(0px, calc(${x * 100}% - ${wide} / 2), calc(100% - ${wide}))`, width: wide, top: `${y * 100}%`, transform: `translateY(calc(${-shareBefore(y) * 100}% + ${down}px))` }
}
