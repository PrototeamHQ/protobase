// @vitest-environment jsdom
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { Dialog, Input } from '@protobase/layout'
import type { CallStep, FlowAnswers } from './flow-steps'
import { flow, mount, press, type } from '../testing/flow-dialog-harness'

type Sent = { call: string; form: Record<string, unknown> }

// The runner's side: the check answers each repository's own default branch
const runner = (sent: Sent[]) => async (calls: CallStep[], answers: FlowAnswers) => {
  let reached = answers
  for (const step of calls) {
    if (!('call' in step)) continue
    sent.push({ call: step.call, form: { ...reached.form } })
    const branch = reached.form.repository === 'site' ? 'develop' : 'main'
    if (step.name !== undefined) reached = { ...reached, data: { ...reached.data, [step.name]: { default_branch: branch } } }
  }
  return reached
}

const input = (label: string) => [...document.querySelectorAll('input')].find((each) => each.labels?.[0]?.textContent?.includes(label))

describe('Back in a flow dialog', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it("keeps what the person chose, not a default an earlier call's answer filled in", async () => {
    const sent: Sent[] = []
    const trees = {
      repository: Dialog({ title: 'Repository', submit: [{ text: 'Next' }], children: Input({ name: 'repository', label: 'Repository' }) }),
      branch: Dialog({ title: 'Branch', submit: [{ text: 'Link' }], back: 'Back', children: Input({ name: 'branch', label: 'Branch', defaultValue: '{{@data.check.default_branch}}' }) }),
    }
    const { done, unmount } = await mount(flow([{ dialog: 'repository' }, { call: 'check-repo', name: 'check' }, { dialog: 'branch' }, { call: 'link-repo' }]), trees, runner(sent))
    await type('Repository', 'shop')
    await press('Next')
    expect(input('Branch')?.value).toBe('main')
    await press('Back')
    await type('Repository', 'site')
    await press('Next')
    expect(input('Branch')?.value).toBe('develop')
    await press('Link')
    expect(sent.at(-1)).toEqual({ call: 'link-repo', form: { repository: 'site', branch: 'develop' } })
    expect(done).toHaveBeenCalledOnce()
    await unmount()
  })
  it('keeps nothing of a value that only another answer held the input at', async () => {
    const sent: Sent[] = []
    const email = Input({ name: 'email', label: 'Email', value: [{ text: '{{@data.check.default_branch}}@lab.example', when: "@data.check.default_branch = 'main'" }] })
    const trees = {
      repository: Dialog({ title: 'Repository', submit: [{ text: 'Next' }], children: Input({ name: 'repository', label: 'Repository' }) }),
      owner: Dialog({ title: 'Owner', submit: [{ text: 'Link' }], back: 'Back', children: email }),
    }
    const { unmount } = await mount(flow([{ dialog: 'repository' }, { call: 'check-repo', name: 'check' }, { dialog: 'owner' }, { call: 'link-repo' }]), trees, runner(sent))
    await type('Repository', 'shop')
    await press('Next')
    expect(input('Email')?.value).toBe('main@lab.example')
    await press('Back')
    await type('Repository', 'site')
    await press('Next')
    expect(input('Email')?.value).toBe('')
    await press('Link')
    expect(sent.at(-1)?.form.email).toBeUndefined()
    await unmount()
  })

  it('sends a held value, and what was typed before it was held once it no longer is', async () => {
    const sent: Sent[] = []
    const inputs = [Input({ name: 'myself', label: 'Myself', type: 'checkbox' }), Input({ name: 'email', label: 'Email', value: [{ text: 'ana@lab.example', when: '@form.myself = true' }] })]
    const { unmount } = await mount(flow([{ dialog: 'owner' }, { call: 'link-repo' }]), { owner: Dialog({ title: 'Owner', submit: [{ text: 'Link' }], stays: '@form.myself = true', children: inputs }) }, async (calls, answers) => {
      await runner(sent)(calls, answers)
      throw new Error('Not now')
    })
    const tick = () => act(async () => input('Myself')!.click())
    await type('Email', 'bo@lab.example')
    await tick()
    await press('Link')
    await tick()
    expect(input('Email')?.value).toBe('bo@lab.example')
    await press('Link')
    expect(sent.map(({ form }) => form.email)).toEqual(['ana@lab.example', 'bo@lab.example'])
    await unmount()
  })
})
