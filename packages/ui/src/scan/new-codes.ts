/** The codes in view, each with when it was last seen, in milliseconds. */
export type InView = ReadonlyMap<string, number>

/** How long a code is out of view before it counts as shown again: longer than a picture or two that come out unsharp. */
export const goneAfter = 1_000

/**
 * Which of the codes `seen` in one picture count as scanned. A code held before the camera is seen many times a second
 * and counts once, until it has been away; two of the same part are so two scans.
 */
export const newCodes = (before: InView, seen: readonly string[], now: number): { inView: InView; fresh: string[] } => {
  const stays = [...before].filter(([, last]) => now - last < goneAfter)
  const inView = new Map(stays)
  const fresh = [...new Set(seen)].filter((code) => !inView.has(code))
  for (const code of seen) inView.set(code, now)
  return { inView, fresh }
}
