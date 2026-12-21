// @vitest-environment jsdom
import { createElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@protobase/client'
import { Dialog, Input, Text } from '@protobase/layout'
import type { CallStep, FlowAnswers } from './flow-steps'
import { flow, mount, press, type } from '../testing/flow-dialog-harness'
import { markRefusedAt } from './refused-calls'

// The person confirms it's them at once
let confirmed = false
vi.mock('../confirm-sign-in', () => ({
  ConfirmSignIn: ({ onConfirmed }: { onConfirmed: () => void }) =>
    createElement('button', { type: 'button', onClick: () => ((confirmed = true), onConfirmed()) }, 'Confirm it is me'),
}))

type Sent = { call: string; form: Record<string, unknown>; last: boolean }

// The runner's side, as use-run-action's callFlow keeps it: one call needs a strong sign-in until the person confirmed
const runner = (sent: Sent[], strong: string) => async (calls: CallStep[], answers: FlowAnswers, last: boolean) => {
  let reached = answers
  for (const [at, step] of calls.entries()) {
    if (!('call' in step)) continue
    sent.push({ call: step.call, form: { ...reached.form }, last })
    if (step.call === strong && !confirmed) {
      const refusal = new ApiError({ type: 'urn:protobase:problem:strong-sign-in-required', title: 'Forbidden', status: 403, minutes: 15 } as never)
      markRefusedAt(refusal, { reached, rest: calls.slice(at) })
      throw refusal
    }
    if (step.name !== undefined) reached = { ...reached, data: { ...reached.data, [step.name]: { diverged: false } } }
  }
  return reached
}


describe('a flow dialog after a strong sign-in', () => {
  beforeEach(() => {
    confirmed = false
    document.body.innerHTML = ''
  })

  it('goes on from the refused call of a dialog its button ran past, and runs it once', async () => {
    const sent: Sent[] = []
    const trees = {
      repository: Dialog({ title: 'Repository', submit: [{ text: 'Check' }], children: Input({ name: 'repository', label: 'Repository' }) }),
      diverged: Dialog({ title: 'Diverged', submit: [{ text: 'Link anyway' }], children: Text({ children: 'It diverged' }) }),
    }
    const { done, unmount } = await mount(flow([{ dialog: 'repository' }, { call: 'check-repo', name: 'check' }, { dialog: 'diverged', when: '@data.check.diverged = true' }, { call: 'link-repo' }]), trees, runner(sent, 'link-repo'))
    await type('Repository', 'shop')
    await press('Check')
    await press('Confirm it is me')
    expect(sent.map(({ call, last }) => `${call}${last ? ' (last)' : ''}`)).toEqual(['check-repo', 'link-repo (last)', 'link-repo (last)'])
    expect(done).toHaveBeenCalledOnce()
    await unmount()
  })

  it("runs a dialog's calls anew after Back, with what is answered now", async () => {
    const sent: Sent[] = []
    const trees = {
      account: Dialog({ title: 'Account', submit: [{ text: 'Next' }], children: Input({ name: 'account', label: 'Account' }) }),
      repository: Dialog({ title: 'Repository', submit: [{ text: 'Link' }], back: 'Back', children: Input({ name: 'repository', label: 'Repository' }) }),
    }
    const { unmount } = await mount(flow([{ dialog: 'account' }, { call: 'check-account' }, { dialog: 'repository' }, { call: 'link-repo' }]), trees, runner(sent, 'link-repo'))
    await type('Account', 'acme')
    await press('Next')
    await type('Repository', 'shop')
    await press('Link')
    await press('Back')
    await type('Account', 'other')
    const before = sent.length
    await press('Next')
    expect(sent.slice(before).map(({ call, form }) => [call, form.account])).toEqual([['check-account', 'other']])
    await unmount()
  })

  it('sends an answer changed while it asked, running the calls again from the start', async () => {
    const sent: Sent[] = []
    const trees = { repository: Dialog({ title: 'Repository', submit: [{ text: 'Connect' }], children: Input({ name: 'repository', label: 'Repository' }) }) }
    const { unmount } = await mount(flow([{ dialog: 'repository' }, { call: 'connect-repo' }]), trees, runner(sent, 'connect-repo'))
    await type('Repository', 'shop')
    await press('Connect')
    await type('Repository', 'site')
    await press('Confirm it is me')
    expect(sent.at(-1)).toMatchObject({ call: 'connect-repo', form: { repository: 'site' } })
    await unmount()
  })
})
