/** One order as a dot of the spread: where it is drawn, and which order it opens. */
export type Dot = { key: string; x: number; y: number; status: string }

const margin = 12

/**
 * Places each order by when it was created (left to right) and its total (bottom to top) within `width` by `height`,
 * leaving out a row that has no date or total.
 */
export const layoutDots = (rows: readonly Record<string, unknown>[], { width, height }: { width: number; height: number }): Dot[] => {
  const points = rows.flatMap((row) => {
    const at = Date.parse(String(row.created_at ?? ''))
    const total = Number(row.total)
    return Number.isFinite(at) && Number.isFinite(total) ? [{ key: String(row.id), at, total, status: String(row.status ?? '') }] : []
  })
  if (points.length === 0) return []
  const [first, last] = [Math.min(...points.map((point) => point.at)), Math.max(...points.map((point) => point.at))]
  const most = Math.max(...points.map((point) => point.total), 1)
  const across = (at: number) => (last === first ? width / 2 : margin + ((at - first) / (last - first)) * (width - 2 * margin))
  return points.map((point) => ({ key: point.key, x: across(point.at), y: height - margin - (point.total / most) * (height - 2 * margin), status: point.status }))
}

/** The dot under a point, within a few pixels, the nearest one when several are. */
export const dotAt = (dots: readonly Dot[], x: number, y: number, reach = 6): Dot | undefined =>
  dots
    .map((dot) => ({ dot, distance: Math.hypot(dot.x - x, dot.y - y) }))
    .filter(({ distance }) => distance <= reach)
    .sort((a, b) => a.distance - b.distance)[0]?.dot
