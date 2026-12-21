// @vitest-environment jsdom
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
})
