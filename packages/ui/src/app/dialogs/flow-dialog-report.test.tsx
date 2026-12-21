// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@protobase/client'
import { Dialog, Input } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { FlowEnded } from './flow-ended'
import { mount, press, type } from '../testing/flow-dialog-harness'

const reported = vi.hoisted(() => [] as unknown[])
vi.mock('../error-reporting', async (actual) => ({ ...(await actual<object>()), reportError: (error: unknown) => reported.push(error) }))

const down = new ApiError({ type: 'urn:protobase:problem:server-error', title: 'Internal Server Error', status: 500, detail: 'The code host is down' })

describe("a flow dialog's failure, for a flow that asks for it to be reported", () => {
  beforeEach(() => {
    reported.length = 0
    document.body.innerHTML = ''
  })

  it("is reported when a call that ends the flow in the app's words fails, as when one without them does", async () => {
    const action = { name: 'connect', label: 'Connect', report: true, run: { kind: 'flow', steps: [{ dialog: 'repo' }, { call: 'connect', failed: { text: 'Not connected' } }] } } as unknown as ActionModel
    const trees = { repo: Dialog({ title: 'Repository', submit: [{ text: 'Connect' }], children: Input({ name: 'repository', label: 'Repository' }) }) }
    const { done, unmount } = await mount(action, trees, async () => Promise.reject(new FlowEnded(down)))
    await type('Repository', 'shop')
    await press('Connect')
    expect(reported).toEqual([down])
    expect(done).toHaveBeenCalledOnce()
    await unmount()
  })
})
