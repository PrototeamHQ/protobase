/**
 * How many of `count` equally wide buttons show in a row of `width`, with `gap` between them: all when they fit,
 * otherwise as many as leave room for the button of the menu that holds the rest.
 */
export const fitCount = ({ width, button, gap, count }: { width: number; button: number; gap: number; count: number }) => {
  const room = Math.floor((width + gap) / (button + gap))
  return count <= room ? count : Math.max(0, room - 1)
}
