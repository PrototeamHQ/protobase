// @vitest-environment jsdom
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { Dialog, Input } from '@protobase/layout'
import type { CallStep, FlowAnswers } from './flow-steps'
import { flow, mount, settle, type } from '../testing/flow-dialog-harness'

describe('a flow dialog that stays open on what its calls answered', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('sends nothing again on Enter in its input, as it has only Close', async () => {
    const sent: string[] = []
    const runner = async (calls: CallStep[], answers: FlowAnswers) => {
      for (const step of calls) if ('call' in step) sent.push(step.call)
      return answers
    }
    const trees = { token: Dialog({ title: 'Token', submit: [{ text: 'Make token' }], stays: true, children: Input({ name: 'label', label: 'Label' }) }) }
    const { unmount } = await mount(flow([{ dialog: 'token' }, { call: 'make-token' }]), trees, runner)
    await type('Label', 'ci')
    const enter = async () => {
      await act(async () => void document.querySelector('form')!.requestSubmit())
      await settle()
    }
    await enter()
    expect(sent).toEqual(['make-token'])
    await enter()
    expect(sent).toEqual(['make-token'])
    await unmount()
  })
})

describe('Enter in the one input of a flow dialog', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it.each([
    ['sends nothing while its button does not draw', '@form.search = \'ready\'', 'x', []],
    ['sends it while its button draws', '@form.search = \'ready\'', 'ready', ['link-repo']],
  ])('%s', async (_, when, typed, calls) => {
    const sent: string[] = []
    const runner = async (steps: CallStep[], answers: FlowAnswers) => {
      for (const step of steps) if ('call' in step) sent.push(step.call)
      return answers
    }
    const { unmount } = await mount(flow([{ dialog: 'pick' }, { call: 'link-repo' }]), { pick: Dialog({ title: 'Pick', submit: [{ text: 'Link' }], button: when, children: Input({ name: 'search', label: 'Search' }) }) }, runner)
    await type('Search', typed)
    await act(async () => void document.querySelector('form')!.requestSubmit())
    await settle()
    expect(sent).toEqual(calls)
    await unmount()
  })
})
