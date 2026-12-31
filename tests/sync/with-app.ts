import { afterEach, expect, vi } from 'vitest'
import type { Behaviour } from './mock-crm'
import { openSyncedApp, type AppOptions, type SyncedApp } from './synced-app'

/** Opens an app per test, closes it, and fails the test when a job failed that the test did not ask about (`failures`). */
export const withApp = () => {
  vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })
  let app: SyncedApp | undefined
  let asked = 0
  afterEach(async () => {
    const failed = (await app?.failedJobs()) ?? []
    const errors = app?.errors ?? []
    await app?.close()
    app = undefined
    expect([...errors, ...failed.slice(asked)]).toEqual([])
    asked = 0
  })
  const open = async (behaviour?: Behaviour, options?: AppOptions) => (app = await openSyncedApp(behaviour, options))
  /** What the admins' list of failed jobs says of the jobs that failed since it was last asked. */
  const failures = async () => {
    const failed = (await app!.failedJobs()).slice(asked)
    asked += failed.length
    return failed
  }
  return { open, failures }
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
