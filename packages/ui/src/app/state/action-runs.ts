import { useMemo } from 'react'
import { createStateStore, type OwnStateStore } from './state-store'
import { useStateStores } from './state-stores'

/** What `@action.<name>.<state>` reads of an action's runs since the page opened (`state-paths.ts`). */
export type ActionRun = { running: boolean; failed: boolean; error?: string; ran: boolean; answer: Readonly<Record<string, unknown>> }

export type ActionRuns = Readonly<Record<string, ActionRun>>

/** A page's store of its actions' runs, by action name. */
export const createActionRuns = () => createStateStore<ActionRuns>({})

const idle: ActionRun = { running: false, failed: false, ran: false, answer: {} }

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Tells the page's actions store how a run of an action goes: it starts, fails with an error, or succeeds with what its
 * flow's named calls answered. Nothing around it holds the runs outside a page's tree.
 */
export const useReportRun = () => {
  const store = useStateStores().action as OwnStateStore<ActionRuns> | undefined
  return useMemo(() => {
    const change = (name: string, next: (run: ActionRun) => ActionRun) => store?.update((runs) => ({ ...runs, [name]: next(runs[name] ?? idle) }))
    return {
      started: (name: string) => change(name, (run) => ({ ...run, running: true, failed: false, error: undefined })),
      failed: (name: string, error: unknown) => change(name, (run) => ({ ...run, running: false, failed: true, error: message(error) })),
      ran: (name: string, answer: Readonly<Record<string, unknown>> = {}) => change(name, (run) => ({ ...run, running: false, failed: false, error: undefined, ran: true, answer })),
      // A run that ended without succeeding or failing, such as a step-up the person closed
      stopped: (name: string) => change(name, (run) => (run.running ? { ...run, running: false } : run)),
    }
  }, [store])
}
