// @vitest-environment jsdom
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '@protobase/client'
import { Dialog, FunctionData, Input } from '@protobase/layout'
import type { CallStep, FlowAnswers } from './flow-steps'
import { button, flow, mount, press, settle, type } from '../testing/flow-dialog-harness'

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

describe('a flow dialog whose check refuses its inputs', () => {
  it('moves the focus to the first at once, and never from what is typed next', async () => {
    document.body.innerHTML = ''
    const trees = { mail: Dialog({ title: 'Mail', submit: [{ text: 'Save' }], children: [Input({ name: 'host', label: 'Host', required: true }), Input({ name: 'password', label: 'Password', required: true })] }) }
    const { unmount } = await mount(flow([{ dialog: 'mail' }, { call: 'set-mail' }]), trees, async (_, answers) => answers)
    await act(async () => button('Save')!.click())
    const [host] = document.querySelectorAll('input')
    expect(document.activeElement).toBe(host)
    // The host is right now and only the password is still refused
    await type('Host', 's')
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(document.activeElement).toBe(host)
    await unmount()
  })
})

describe('a flow dialog that opens after its read', () => {
  it('stays drawn with what was typed while a refused call has its read read again', async () => {
    document.body.innerHTML = ''
    // Its read answers until the test holds it
    let held = false
    let heldReads = 0
    const trees = { limits: Dialog({ title: 'Limits', opensAfterRead: true, submit: [{ text: 'Save' }], children: [FunctionData({ name: 'server', function: 'read-server', children: '' }), Input({ name: 'cores', label: 'Cores' })] }) }
    const refuse = () => Promise.reject(new ApiError({ type: 'urn:protobase:problem:refused', title: 'Refused', status: 422, detail: 'Too many cores' }))
    const { queryClient, unmount } = await mount(flow([{ dialog: 'limits' }, { call: 'set-limits' }]), trees, refuse, () => (held ? ((heldReads += 1), new Promise(() => {})) : Promise.resolve({ cores: 4 })))
    await settle()
    await type('Cores', '64')
    const cores = document.querySelector('input')
    await press('Save')
    held = true
    await act(async () => void queryClient.invalidateQueries())
    await settle()
    expect(heldReads).toBe(1)
    expect(document.querySelector('input')).toBe(cores)
    expect(cores?.value).toBe('64')
    expect(document.body.textContent).toContain('Too many cores')
    await unmount()
  })
})

describe('what a button beside the dialog\'s own said', () => {
  const steps = [{ dialog: 'mail', buttons: [{ label: 'Send test', failure: 'line', calls: [{ call: 'test-mail' }], ran: 'The server took it.' }] }, { call: 'set-mail' }]
  const trees = { mail: Dialog({ title: 'Mail server', submit: [{ text: 'Save' }], children: Input({ name: 'to', label: 'To' }) }) }
  const texts = () => document.body.textContent
  // Each call is refused in its own words, but one the test lets through
  const runner = (through: string[] = []) => async (calls: CallStep[], answers: FlowAnswers) => {
    for (const step of calls) if ('call' in step && !through.includes(step.call)) throw new Error(`${step.call} refused`)
    return answers
  }

  it.each([
    ['its refusal', [], 'test-mail refused'],
    ['its success', ['test-mail'], 'The server took it.'],
  ])('goes with a Save, refused or not, and is said again by its next press: %s', async (_, through, said) => {
    document.body.innerHTML = ''
    const { unmount } = await mount(flow(steps), trees, runner(through))
    await press('Send test')
    expect(texts()).toContain(said)
    await press('Save')
    expect(texts()).toContain('set-mail refused')
    expect(texts()).not.toContain(said)
    await press('Send test')
    expect(texts()).toContain(said)
    await unmount()
  })
})
