/**
 * A writer of a position that only moves forward, at most once per `every` milliseconds: the first move after a quiet
 * interval is written at once, and the moves within the interval after it wait for its end and go as one, the
 * furthest of them.
 */
export const readThrottle = (every: number, write: (furthest: number) => void, now = () => Date.now()) => {
  let wanted = 0
  let wroteAt = -Infinity
  let waiting: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    waiting = undefined
    wroteAt = now()
    write(wanted)
  }
  return (position: number) => {
    wanted = Math.max(wanted, position)
    if (waiting) return
    const wait = wroteAt + every - now()
    if (wait <= 0) flush()
    else waiting = setTimeout(flush, wait)
  }
}
