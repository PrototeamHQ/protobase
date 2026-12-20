import { describe, expect, it } from 'vitest'
import { Checklist, Form, Input, Select } from '@protobase/layout'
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
    expect(givenAnswers(form, { name: 'pool', host_ids: '1,2', password: 'hunter2', other: 'x' })).toEqual({ name: 'pool', host_ids: ['1', '2'] })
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
