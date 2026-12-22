/** Answers the host gives by request id: `wait` resolves with the answer to `id` once `settle` hears it. */
export const pendingAnswers = <A>() => {
  const waiting = new Map<string, (answer: A) => void>()
  let next = 0
  return {
    id: () => `r${(next += 1)}`,
    wait: (id: string) => new Promise<A>((resolve) => void waiting.set(id, resolve)),
    settle: (id: string, answer: A) => {
      waiting.get(id)?.(answer)
      waiting.delete(id)
    },
  }
}
