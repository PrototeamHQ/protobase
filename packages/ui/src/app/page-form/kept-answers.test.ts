import { describe, expect, it } from 'vitest'
import { Checklist, Confirm, Form, Input, RecordInput, Select } from '@protobase/layout'
import { givenAnswers, keptChange } from './kept-answers'

const form = Form({
  submit: 'Add',
  create: 'operations',
  keepAnswers: true,
  children: [
    Input({ name: 'name', label: 'Name' }),
    Select({ name: 'type', label: 'Kind', choices: ['dir', 'netfs'] }),
    Checklist({ name: 'host_ids', label: 'Hosts', choices: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }] }),
    Input({ name: 'password', label: 'Password', type: 'secret' }),
  ],
})

describe('givenAnswers', () => {
  it('starts the inputs from the address, a checklist from its ids split by commas, never a secret', () => {
    // Each id as its choice gives it, a number as a number
    expect(givenAnswers(form, { name: 'pool', host_ids: '1,2', password: 'hunter2', other: 'x' })).toEqual({ name: 'pool', host_ids: [1, 2] })
  })

  it('gives back a choice with a number id as that number, and one no choice has as its text', () => {
    const plans = Form({ submit: 'Pick', call: 'pick', keepAnswers: true, children: [Select({ name: 'plan', label: 'Plan', choices: [{ id: 1, name: 'Free' }, { id: 2, name: 'Pro' }] })] })
    expect(givenAnswers(plans, { plan: '2' })).toEqual({ plan: 2 })
    expect(givenAnswers(plans, { plan: '9' })).toEqual({ plan: '9' })
  })

  it("gives each back in its input's type, a box's tick and a record's key, and never a press a link would make", () => {
    const typed = Form({
      submit: 'Add',
      call: 'add',
      keepAnswers: true,
      children: [
        Input({ name: 'myself', label: 'Add yourself', type: 'checkbox' }),
        RecordInput({ name: 'host', label: 'Host', resource: 'hosts' }),
        RecordInput({ name: 'disks', label: 'Disks', resource: 'disks', multiple: true }),
        Confirm({ name: 'key_ok', label: 'I saved the key' }),
      ],
    })
    const numeric = (resource: string) => resource === 'hosts' || resource === 'disks'
    expect(givenAnswers(typed, { myself: 'true', host: '42', disks: '1,2', key_ok: 'x' }, numeric)).toEqual({ myself: true, host: 42, disks: [1, 2] })
    expect(givenAnswers(typed, { myself: 'false', host: 'abc' }, () => false)).toEqual({ myself: false, host: 'abc' })
  })
})

describe('keptChange', () => {
  it('writes only what differs from the address, and takes out what was emptied', () => {
    expect(keptChange(form, { name: 'pool', type: 'netfs', host_ids: [1, 2], password: 'hunter2' }, { name: 'pool' })).toEqual({ type: 'netfs', host_ids: '1,2' })
    expect(keptChange(form, { name: '', host_ids: [] }, { name: 'pool', host_ids: '1' })).toEqual({ name: undefined, host_ids: undefined })
    expect(keptChange(form, { name: 'pool' }, { name: 'pool' })).toEqual({})
  })
})

describe('shownProblems', () => {
  it('shows a check only under an answered input, and every one once pressed', async () => {
    const { shownProblems } = await import('./form-checks')
    const problems = { name: 'Use letters', path: 'A full path' }
    expect(shownProblems(problems, { name: 'a b', path: '' }, false)).toEqual([{ field: 'name', message: 'Use letters' }])
    expect(shownProblems(problems, { name: 'a b' }, true)).toEqual([{ field: 'name', message: 'Use letters' }, { field: 'path', message: 'A full path' }])
  })
})

describe('kept answers after a call starts over', () => {
  it('drop an emptied input from the address and keep the default one returns to', () => {
    const form = Form({ submit: 'Import', call: 'import', keepAnswers: true, children: [Input({ name: 'address', label: 'Host' }), Input({ name: 'user', label: 'User', defaultValue: 'root' })] })
    expect(keptChange(form, { address: undefined, user: 'root' }, { address: 'esx1', user: 'admin' })).toEqual({ address: undefined, user: 'root' })
  })
})
