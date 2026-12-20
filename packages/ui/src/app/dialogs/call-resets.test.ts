import { describe, expect, it } from 'vitest'
import { Form, FunctionCall, Input, Show } from '@protobase/layout'
import { callResets } from './flow-form'

describe('callResets', () => {
  it('names each call whose answer a change of an input forgets, a hidden one included', () => {
    const form = Form({
      submit: 'Import',
      call: 'import',
      children: [
        Input({ name: 'address', label: 'Host' }),
        FunctionCall({ name: 'key', function: 'read_key', label: 'Read', resetOn: ['address', 'user'], children: Show({ when: '@form.ok', children: FunctionCall({ name: 'session', function: 'connect', label: 'Connect', resetOn: ['address'] }) }) }),
      ],
    })
    expect(callResets(form)).toEqual(new Map([['address', ['key', 'session']], ['user', ['key']]]))
  })
})
