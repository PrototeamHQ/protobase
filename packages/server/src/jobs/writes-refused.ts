// SQLSTATE 25006: the database refuses writes, as during a deploy's write freeze. That is a reason to wait, not a failure.
export const refusesWrites = (error: unknown) => (error as { code?: unknown } | null)?.code === '25006'

/**
 * Runs `write` now and, while the database refuses it, again every `waitMs` in the background until it passes, so a
 * process starts while an update holds the writes and does its part once they return. The first try's other errors
 * throw; a later try's go to `report` and end the tries. `stop` ends them and waits for one under way.
 */
export const writeWhenAllowed = async (write: () => Promise<void>, report: (error: unknown) => void, waitMs = 5_000) => {
  const passed = await write().then(
    () => true,
    (error: unknown) => {
      if (!refusesWrites(error)) throw error
      return false
    },
  )
  if (passed) return { stop: async () => {} }

  let trying: Promise<void> | undefined
  const timer = setInterval(() => {
    if (trying) return
    trying = write()
      .then(
        () => clearInterval(timer),
        (error: unknown) => {
          if (refusesWrites(error)) return
          clearInterval(timer)
          report(error)
        },
      )
      .finally(() => {
        trying = undefined
      })
  }, waitMs)
  timer.unref?.()
  return {
    stop: async () => {
      clearInterval(timer)
      await trying
    },
  }
}
