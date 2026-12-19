import { defaultMaxBatchOperations } from './schema'

/**
 * How many operations one batch write takes, from the app's `maxBatchOperations`: a whole number of 1 or more, which a
 * config value read from the environment gives as its digits. Anything else stops the server at start, naming it, as a
 * limit that is not a number would refuse no batch.
 */
export const batchLimit = (configured: unknown) => {
  if (configured === undefined) return defaultMaxBatchOperations
  const limit = typeof configured === 'string' && /^\d+$/.test(configured.trim()) ? Number(configured) : configured
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1) throw new Error(`maxBatchOperations must be a whole number of 1 or more, not ${JSON.stringify(configured)}`)
  return limit
}
