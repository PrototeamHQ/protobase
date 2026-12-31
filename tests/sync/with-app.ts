import { afterEach, expect, vi } from 'vitest'
import type { Behaviour, Contact } from './mock-crm'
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
  /** An app with one contact both sides have. */
  const openWithContact = async (behaviour?: Behaviour, options?: AppOptions, values: Partial<Contact> = {}) => {
    const opened = await open(behaviour, options)
    const theirs = opened.crm.create('contacts', { email: 'one@crm.test', phone: '1', score: 1, ...values })
    await opened.poll()
    const { id } = await opened.contact(theirs.id)
    return { app: opened, crm: opened.crm, theirs, id: id as number }
  }
  /** What the admins' list of failed jobs says of the jobs that failed since it was last asked. */
  const failures = async () => {
    const failed = (await app!.failedJobs()).slice(asked)
    asked += failed.length
    return failed
  }
  return { open, openWithContact, failures }
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
