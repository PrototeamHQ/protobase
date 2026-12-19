import type { FrameHeight } from '@protobase/layout'

/**
 * How tall the host draws a frame whose page says it is `reported` pixels tall (none yet: its least), within the
 * frame's declared range, a `vh` maximum taken of a window `viewport` pixels tall. The page around it scrolls; only a
 * page taller than the maximum scrolls inside the frame, the one place an inner scroll box is the frame's own choice.
 */
export const frameHeight = ({ min, max }: FrameHeight, reported: number | undefined, viewport: number) => {
  const most = max === undefined ? Number.POSITIVE_INFINITY : typeof max === 'number' ? max : Math.round((Number.parseFloat(max) / 100) * viewport)
  return Math.max(min, Math.min(Math.ceil(reported ?? min), Math.max(min, most)))
}
