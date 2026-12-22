/**
 * Where each item of a list read again was before, by its key: its own place while it stands there still, else the first
 * place that held its key and that no other item took; none for an item new to the list.
 */
export const placesBefore = (before: readonly string[], now: readonly string[]) => {
  const taken = new Set(now.flatMap((key, at) => (before[at] === key ? [at] : [])))
  return now.map((key, at) => {
    if (before[at] === key) return at
    const from = before.findIndex((other, place) => other === key && !taken.has(place))
    if (from === -1) return
    taken.add(from)
    return from
  })
}

/** `keys` as each row's own: one that stands more than once with how many of it came before. */
export const distinctKeys = (keys: readonly string[]) => {
  const seen = new Map<string, number>()
  return keys.map((key) => {
    const at = seen.get(key) ?? 0
    seen.set(key, at + 1)
    return `${at} ${key}`
  })
}
