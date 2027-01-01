/** A code found in a picture, and where it is in it. */
export type FoundCode = { rawValue: string; format: string; boundingBox: { x: number; y: number; width: number; height: number } }

/** The codes, the one nearest the picture's middle first: a type plate holds several, and the person aims at one. */
export const nearestFirst = (codes: FoundCode[], picture: { width: number; height: number }) => {
  const away = ({ boundingBox: box }: FoundCode) => Math.hypot(box.x + box.width / 2 - picture.width / 2, box.y + box.height / 2 - picture.height / 2)
  return [...codes].sort((a, b) => away(a) - away(b))
}
