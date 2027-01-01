import type { PinProps } from '@protobase/layout'

const clamp = (value: number, least: number, most: number) => Math.min(Math.max(value, least), most)

/**
 * How much of what sits at a spot is before it, for a spot at `share` of the picture: half, so the spot is its middle,
 * and less towards the start or more towards the end, so it stays on a picture at least twice its size.
 */
export const shareBefore = (share: number) => (share < 0.25 ? 2 * share : share > 0.75 ? 2 * share - 1 : 0.5)

/** Where the number of a pin goes, `down` pixels further to keep off another. */
export const numberPlace = ({ x, y }: Pick<PinProps, 'x' | 'y'>, down = 0) => ({ left: `${x * 100}%`, top: `${y * 100}%`, transform: `translate(${-shareBefore(x) * 100}%, calc(${-shareBefore(y) * 100}% + ${down}px))` })

/** Where what a pin holds goes on the picture, as wide as it says, `down` pixels further to keep off another. */
export const fieldsPlace = ({ x, y, width }: Pick<PinProps, 'x' | 'y' | 'width'>, down = 0) => ({ left: `${clamp(x - width / 2, 0, 1 - width) * 100}%`, width: `${width * 100}%`, top: `${y * 100}%`, transform: `translateY(calc(${-shareBefore(y) * 100}% + ${down}px))` })
