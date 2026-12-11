/** A lane of a job's worker as pg-boss lists it (`getWipData`): its id and how many jobs it holds now. */
export type Lane = { id: string; count: number }

/**
 * The lanes to wake for `jobs` new jobs, one lane each, as each fetches one job: idle lanes before busy ones, which
 * fetch once their job ends, taken in turn from the lane at `from`. `next` is the place after the last lane woken, where
 * the next wake starts, so enqueues in quick succession wake other lanes than one that has not fetched yet.
 */
export const lanesToWake = (lanes: readonly Lane[], from: number, jobs: number) => {
  if (lanes.length === 0 || jobs <= 0) return { ids: [], next: from }
  const places = lanes.map((_, n) => (from + n) % lanes.length)
  const woken = [...places.filter((place) => lanes[place]!.count === 0), ...places.filter((place) => lanes[place]!.count > 0)].slice(0, jobs)
  return { ids: woken.map((place) => lanes[place]!.id), next: (woken.at(-1)! + 1) % lanes.length }
}
