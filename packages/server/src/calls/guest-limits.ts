import type { Limiter } from '../limits/limiter'

/** Lobby entries an address makes in a minute at most, as the sign-in routes allow sign-ins by default. */
export const entriesPerMinute = 5
/** Unknown or refused tokens an address sends in a minute before the lobby answers it 429 until the minute is over. */
export const refusalsPerMinute = 10
/** Times a waiting guest asks after their wait in a minute at most: one a second, with room. */
export const pollsPerMinute = 120

const minute = (max: number) => ({ window: 60, max })

/** The lobby's limits, by address and by guest, counted in `limiter`, which every process serving the app shares. */
export const guestLimits = (limiter: Limiter) => ({
  /** Whether the address sent too many refused tokens this minute. */
  blocked: async (address: string) => (await limiter.spent(`calls-refusals|${address}`, minute(refusalsPerMinute))) > 0,
  refused: async (address: string) => void (await limiter.take(`calls-refusals|${address}`, minute(refusalsPerMinute))),
  /** Takes one entry of the address: whether it fits. */
  enter: async (address: string) => (await limiter.take(`calls-entries|${address}`, minute(entriesPerMinute))) === 0,
  /** Takes one ask of the guest: whether it fits. */
  poll: async (guest: string) => (await limiter.take(`calls-polls|${guest}`, minute(pollsPerMinute))) === 0,
})

export type GuestLimits = ReturnType<typeof guestLimits>
