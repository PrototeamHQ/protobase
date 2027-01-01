/** What the app's own code threw on a change, such as a `to` that takes no empty value: of one `field`, when that is known. */
export class OwnCodeError extends Error {
  override name = 'OwnCodeError'

  constructor(override readonly cause: unknown, readonly field?: string) {
    super('It was not sent, as this app could not make the request for it')
  }
}

/** Runs code of the app, so that what it throws is told from what the source or the database did. */
export const runOwn = <T>(work: () => T, field?: string): T => {
  try {
    return work()
  } catch (error) {
    throw new OwnCodeError(error, field)
  }
}
