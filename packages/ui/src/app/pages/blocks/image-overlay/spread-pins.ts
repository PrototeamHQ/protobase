/** What a pin draws on the picture, in CSS pixels from its top left. */
export type PinBox = { left: number; top: number; width: number; height: number }

const gap = 4

const overlaps = (one: PinBox, other: PinBox) =>
  one.left < other.left + other.width && other.left < one.left + one.width && one.top < other.top + other.height && other.top < one.top + one.height

/**
 * How far down each box moves so none covers another or leaves a picture it fits on, in the order given: a box stays where it is when that is free,
 * else it goes to the nearest place right under or above the ones before it, on a picture of `height`, and below the
 * picture when it has none left.
 */
export const spreadPins = (boxes: readonly PinBox[], height: number): number[] => {
  const placed: PinBox[] = []
  return boxes.map((box) => {
    const free = (top: number) => placed.every((other) => !overlaps({ ...box, top }, other))
    // Inside the picture, where it fits
    const own = Math.max(0, Math.min(box.top, height - box.height))
    const elsewhere = () => {
      const beside = placed
        .flatMap((other) => [other.top + other.height + gap, other.top - box.height - gap])
        .filter((top) => top >= 0 && top + box.height <= height && free(top))
        .sort((one, other) => Math.abs(one - own) - Math.abs(other - own))
      return beside[0] ?? Math.max(height, ...placed.map((other) => other.top + other.height)) + gap
    }
    const top = free(own) ? own : elsewhere()
    placed.push({ ...box, top })
    return top - box.top
  })
}
