import type { Db } from '@protobase/query'
import type { Effect, EffectModel } from '@protobase/schema'
import type { Deps } from '../deps'
import { defineJob } from '../jobs/define-job'
import type { Entry } from '../registry'
import { runJobName } from './effects-sql'
import { ownership, pendingChanges, type EffectsIntake, type WatchedEffect } from './pending-changes'
import { claimPending, failPending, settlePending, stillHeld, takePending, type ClaimedChange } from './pending-store'
import { actedOn, runBatch, type Outcome } from './run-batch'
import { settle } from './settled'
import { writeOutcomes } from './write-back'

/** Changes one run of an effect takes at once; a change tried before runs alone. */
const batchSize = 100

/** How long a run holds the changes it took: the job's timeout, after which another run may take them. */
const holdSeconds = 5 * 60

/** Tries of one change before it becomes a dead letter, unless the effect says otherwise. */
export const defaultMaxAttempts = 10

/** An effect of the app: its model, the resource it is on, and its code. */
export type DeclaredEffect = { effect: EffectModel; entry: Entry; definition: Effect }

const declaredOf = (entry: Entry): DeclaredEffect[] => {
  const definitions = entry.source.effectDefinitions?.() ?? {}
  return (entry.model.effects ?? []).map((effect) => {
    const definition = definitions[effect.name]
    if (!definition) throw new Error(`Resource "${entry.name}": effect "${effect.name}" has no code: build the resource with resource(), which keeps it`)
    return { effect, entry, definition }
  })
}

/** Refuses two effects of one name across the app: `protobase effects rerun` and the pending changes know them by it. */
const checkNames = (declared: readonly DeclaredEffect[]) => {
  const seen = new Map<string, string>()
  for (const { effect, entry } of declared) {
    const other = seen.get(effect.name)
    if (other !== undefined) throw new Error(`Resources "${other}" and "${entry.name}" both have an effect named "${effect.name}"; give each its own name`)
    seen.set(effect.name, entry.name)
  }
}

/** The app's effects by name, checked; empty when no resource has any. */
export const declaredEffects = (entries: readonly Entry[]) => {
  const declared = entries.flatMap(declaredOf)
  checkNames(declared)
  return new Map(declared.map((item) => [item.effect.name, item]))
}

/**
 * The resources' effects kept in step: `intake`, which the dispatch of captured changes calls in its transaction, keeps
 * each record's net change in `effects.pending` and queues `effects.run`, which runs each effect on its due changes in
 * batches, writes back the handles and keeps a change that failed for its retry, alone, until it becomes a dead
 * letter; `settled` waits for a record's effects. `schema` is the change capture's (`EventsOptions.schema`).
 * `undefined` when no resource has effects.
 */
export const createEffects = ({ deps, schema }: { deps: Deps; schema: string }) => {
  const byName = declaredEffects(deps.registry.entries)
  if (byName.size === 0) return undefined
  const watched: WatchedEffect[] = [...byName.values()].map(({ effect, entry }) => ({ resource: entry.name, effect, owns: ownership(entry.model, effect) }))

  // One waiting run per effect, and one per change that waits for its retry, at its time.
  const queueRuns = async (db: Db, effects: readonly string[]) => run.enqueueMany(db, [...new Set(effects)].map((effect) => ({ payload: { effect }, options: { key: effect } })))
  const queueRetries = async (db: Db, effect: string, due: readonly { key: string; at: Date }[]) =>
    run.enqueueMany(db, due.map(({ key, at }) => ({ payload: { effect }, options: { key: `${effect}:${key}`, runAt: at } })))

  // Writes the handles of the changes in step, lets them go, and keeps the failed ones for their retry, in one
  // transaction, for the changes the run still holds.
  const finish = async (db: Db, { effect, entry, definition }: DeclaredEffect, outcomes: readonly Outcome[]) => {
    await db.transaction().execute(async (trx) => {
      const held = await stillHeld(trx, effect.name, outcomes.map((outcome) => outcome.change))
      const mine = outcomes.filter((outcome) => held.has(outcome.change.key))
      const written = effect.field === undefined ? mine : await writeOutcomes(trx, entry, effect.field, mine)
      const done = written.filter((outcome): outcome is Outcome & { ok: true } => outcome.ok)
      const failed = written.filter((outcome): outcome is Outcome & { ok: false } => !outcome.ok)
      const kept = await settlePending(trx, effect.name, done.map((outcome) => ({ key: outcome.change.key, sequence: outcome.change.sequence, before: actedOn(effect, outcome) })))
      const due = await failPending(trx, effect.name, failed.map((outcome) => ({ key: outcome.change.key, error: outcome.error })), effect.maxAttempts ?? definition.maxAttempts ?? defaultMaxAttempts)
      if (kept > 0) await queueRuns(trx, [effect.name])
      await queueRetries(trx, effect.name, due)
    })
  }

  const run = defineJob<{ effect: string }>({
    name: runJobName,
    concurrency: 4,
    timeout: holdSeconds * 1000,
    // A run's failures are its changes' own; the job's retries only cover a worker that died.
    maxAttempts: 3,
    run: async ({ effect }, { db, signal }) => {
      const item = byName.get(effect)
      if (!item) return
      const plain = db.unscoped('effects act on every record')
      const claim = (retries: boolean, limit: number) => claimPending(plain, effect, { retries, limit, seconds: holdSeconds })
      for (;;) {
        if (signal.aborted) return
        const fresh = await claim(false, batchSize)
        const batch: ClaimedChange[] = fresh.length > 0 ? fresh : await claim(true, 1)
        if (batch.length === 0) return
        // A run that ends before it lets its changes go, as a worker that dies, leaves them to the run after their hold.
        await run.enqueue(plain, { effect }, { key: `${effect}:held`, mode: 'replace', runAt: new Date(Date.now() + (holdSeconds + 1) * 1000) })
        await finish(plain, item, await runBatch(item.definition, item.effect, batch, { db: plain, signal }))
      }
    },
  })

  const intake: EffectsIntake = async (trx, changes) => {
    const taken = pendingChanges(watched, changes)
    if (taken.length === 0) return
    await takePending(trx, taken)
    await queueRuns(trx, taken.map((change) => change.effect))
  }

  const settled = async (db: Db, resource: string, key: string, timeoutMs?: number) => {
    const entry = deps.registry.find(resource)
    if (!entry) throw new Error(`There is no resource "${resource}"`)
    const effects = [...byName.values()].filter((item) => item.entry.name === entry.name).map((item) => item.effect.name)
    if (effects.length === 0) throw new Error(`The resource "${resource}" has no effects to wait for`)
    await settle({ entry, effects, changes: schema }, db, key, timeoutMs)
  }

  return { jobs: [run], intake, settled }
}
