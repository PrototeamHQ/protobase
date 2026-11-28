import type { Limiter } from '../limits/limiter'
import type { HttpProblem } from '../problem'

/**
 * The refusals of a public workflow address, counted per caller's address in `limiter` under `prefix`: an address
 * refused `perMinute` times waits out the minute before anything is read (`wait`). A route marks a problem it answers
 * as a refusal of the address with `refused`, where it throws it, and its error handler counts it with `charge` as it
 * answers, so the many places that refuse need not wait on the count.
 */
export const addressRefusals = (limiter: Limiter, prefix: string, perMinute: number) => {
  const rule = { window: 60, max: perMinute }
  const marked = new WeakMap<HttpProblem, string>()
  return {
    /** The seconds `address` waits before it is heard again, `0` when it is heard now. */
    wait: (address: string) => limiter.spent(`${prefix}|${address}`, rule),
    /** Marks `problem` as a refusal of `address`, which `charge` counts. */
    refused: (address: string) => (problem: HttpProblem) => {
      marked.set(problem, address)
      return problem
    },
    /** Counts `problem` against its address when `refused` marked it. */
    charge: async (problem: HttpProblem) => {
      const address = marked.get(problem)
      if (address === undefined) return
      await limiter.take(`${prefix}|${address}`, rule)
    },
  }
}
