import { useMemo } from 'react'
import { createStateStore, type OwnStateStore } from './state-store'
import { useStateStores } from './state-stores'

/**
 * What `@action.<name>.<state>` reads of an action's runs since the page opened (`state-paths.ts`): `running` while any
 * of its runs goes, `pending` of them; `failed` and `error`, or `ran` with what its flow's named calls answered, say how
 * the last one to end went.
 */
export type ActionRun = { running: boolean; pending: number; failed: boolean; error?: string; ran: boolean; answer: Readonly<Record<string, unknown>> }

export type ActionRuns = Readonly<Record<string, ActionRun>>

const idle: ActionRun = { running: false, pending: 0, failed: false, ran: false, answer: {} }

// What an action that has not run reads, by the same paths
const idleRun = createStateStore(idle)

/** A page's store of its actions' runs, by action name; an action that has not run reads as idle. */
export const createActionRuns = () => {
  const store = createStateStore<ActionRuns>({})
  const get = (names: readonly string[]) => {
    const [name, ...rest] = names
    if (name === undefined || rest.length === 0 || Object.hasOwn(store.current(), name)) return store.get(names)
    return idleRun.get(rest)
  }
  return { ...store, get }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Tells the page's actions store how one run of an action goes: it starts, fails with an error or succeeds with what
 * its flow's named calls answered, and ends, also when it ends without either, such as a step-up the person closed.
 * Each `started` has one `ended`, so two buttons running the same action keep it running until both end. Nothing around
 * it holds the runs outside a page's tree.
 */
export const useReportRun = () => {
  const store = useStateStores().action as OwnStateStore<ActionRuns> | undefined
  return useMemo(() => {
    const change = (name: string, next: (run: ActionRun) => ActionRun) => store?.update((runs) => ({ ...runs, [name]: next(runs[name] ?? idle) }))
    return {
      started: (name: string) => change(name, (run) => ({ ...run, pending: run.pending + 1, running: true, failed: false, error: undefined })),
      failed: (name: string, error: unknown) => change(name, (run) => ({ ...run, failed: true, error: message(error) })),
      ran: (name: string, answer: Readonly<Record<string, unknown>> = {}) => change(name, (run) => ({ ...run, failed: false, error: undefined, ran: true, answer })),
      ended: (name: string) => change(name, (run) => ({ ...run, pending: Math.max(0, run.pending - 1), running: run.pending > 1 })),
    }
  }, [store])
}
