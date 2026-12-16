/** What the app does with the release its server serves: nothing, or download it and set it next. */
export type Swap = { kind: 'none' } | { kind: 'take' }

export type SwapInput = {
  /** The id of the release the server serves; `undefined` when it gave none. */
  served: string | undefined
  /** The downloaded bundle the app runs and the one it runs at its next start, null for its own files. */
  current: string | null
  next: string | null
}

/**
 * The live updater's rules. A release the app does not run is downloaded and set as the next bundle, which it runs at
 * its next cold start. A release it runs or runs next, or no answer, changes nothing: no answer never takes the app
 * back to its own files, which only a release that fails to start does.
 */
export const swapDecision = ({ served, current, next }: SwapInput): Swap => {
  if (!served || served === current || served === next) return { kind: 'none' }
  return { kind: 'take' }
}
