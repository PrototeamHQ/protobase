import type { Effect, EffectChange, EffectContext, EffectModel } from '@protobase/schema'
import type { Row } from '../types'
import type { ClaimedChange } from './pending-store'

/** What became of one claimed change in a run: in step, with the handle to write back or none, or failed. */
export type Outcome = { change: ClaimedChange } & ({ ok: true; value?: unknown } | { ok: false; error: string })

/** The change as the effect's run gets it, with the handle its field holds in `before`, what it last acted on. */
export const effectChange = (effect: EffectModel, change: ClaimedChange): EffectChange<Row> => ({
  key: change.key,
  before: change.before,
  after: change.after,
  value: effect.field !== undefined && change.before ? (change.before[effect.field] ?? null) : null,
})

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Runs the effect on the claimed changes, as one batch, and gives each change its outcome: the result `run` gave it in
 * the same place. A `run` that throws, or gives other than one result per change, fails every change of the batch,
 * each retried alone. A run cut off by the job's end throws, holding its changes until their hold ends.
 */
export const runBatch = async (definition: Effect, effect: EffectModel, claimed: readonly ClaimedChange[], context: EffectContext): Promise<Outcome[]> => {
  const failAll = (error: string): Outcome[] => claimed.map((change) => ({ change, ok: false, error }))
  // Called inside a promise, so a run that throws before it returns one fails its batch the same way.
  const ran = await Promise.resolve().then(() => definition.run(claimed.map((change) => effectChange(effect, change)), context)).then(
    (results) => ({ results }),
    (error: unknown) => {
      if (context.signal.aborted) throw error
      return { error: message(error) }
    },
  )
  if ('error' in ran) return failAll(ran.error)
  const { results } = ran
  if (!Array.isArray(results) || results.length !== claimed.length) {
    return failAll(`Effect ${effect.name} gave ${Array.isArray(results) ? results.length : 'no'} results for ${claimed.length} changes: give one per change, in their order`)
  }
  return claimed.map((change, index) => {
    const result = results[index]
    if (result?.ok === true) return { change, ok: true, ...('value' in result && result.value !== undefined && { value: result.value }) }
    if (result?.ok === false) return { change, ok: false, error: String(result.error) }
    return { change, ok: false, error: `Effect ${effect.name} gave no result of { ok } for ${change.key}` }
  })
}

/**
 * What a change the run brought in step leaves as `before` for a change that landed meanwhile: the record it acted on,
 * with the handle its field holds now: the one it wrote back, or without one the handle it had, which an `after`
 * captured before an earlier write-back may lack.
 */
export const actedOn = (effect: EffectModel, outcome: Outcome & { ok: true }): Row | null => {
  const { before, after } = outcome.change
  if (!after || effect.field === undefined) return after
  if (outcome.value !== undefined) return { ...after, [effect.field]: outcome.value }
  return before ? { ...after, [effect.field]: before[effect.field] ?? null } : after
}
