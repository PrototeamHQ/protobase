import { describe, expect, it } from 'vitest'
import { createValueErrors, createValueFields, createValueInput } from './create-values'
import type { ActionInputModel } from './model'

const note: ActionInputModel = { name: 'note', kind: 'text', label: 'Note', required: false }
const pin: ActionInputModel = { name: 'pin', kind: 'secret', label: 'PIN', required: true }

describe('createValueErrors', () => {
  it('accepts literals, fields of the record and the answers of its inputs', () => {
    expect(createValueErrors({ kind: 'vm.start', host_id: '{{host_id}}', note: 'From {{name}}: {{@form.note}}', tags: ['{{plan.name}}'] }, [note])).toEqual([])
  })
  it('refuses an input it does not ask for, a secret one, and slots that are neither', () => {
    expect(createValueErrors({ note: '{{@form.reason}}', pin: '{{@form.pin}}', at: '{{@params.at}}', up: '{{../id}}', bad: '{{a b}}' }, [note, pin])).toEqual([
      '"{{@form.reason}}" names input "reason", which it does not ask for',
      '"{{@form.pin}}" names secret input "pin", which a create never writes; ask for it in a flow\'s dialog, whose button\'s calls take it',
      '"{{@params.at}}" is neither a field of the record nor @form.<input>',
      '"{{../id}}" is neither a field of the record nor @form.<input>',
      '"{{a b}}" is neither a field of the record nor @form.<input>',
    ])
  })
})

describe('createValueFields', () => {
  it('names each field of the record the values read once, by its first name', () => {
    expect(createValueFields({ host_id: '{{host_id}}', label: '{{plan.name}} on {{host_id}}', note: '{{@form.note}}', kind: 'vm.start' })).toEqual(['host_id', 'plan'])
  })
})

describe('createValueInput', () => {
  const values = {
    kind: 'pool.create_disk',
    title: 'Disk {{@form.name}} on {{name}}',
    inputs: { pool_id: '{{id}}', name: '{{@form.name}}', size: { gib: '{{@form.capacity_gib}}' } },
    pair: '{{@form.a}}-{{@form.b}}',
    choice: '{{@form.choice}}',
  }

  it('names the input that filled a field, or a key inside its JSON value', () => {
    expect(createValueInput(values, 'title')).toBe('name')
    expect(createValueInput(values, 'inputs', ['name'])).toBe('name')
    expect(createValueInput(values, 'inputs', ['size', 'gib'])).toBe('capacity_gib')
  })

  it('names an input that filled a whole value for a key below it', () => {
    expect(createValueInput(values, 'choice', ['plan', 0])).toBe('choice')
  })

  it('names none where no single input filled the value', () => {
    expect(createValueInput(values, 'kind')).toBeUndefined()
    expect(createValueInput(values, 'inputs')).toBeUndefined()
    expect(createValueInput(values, 'inputs', ['pool_id'])).toBeUndefined()
    expect(createValueInput(values, 'inputs', ['other'])).toBeUndefined()
    expect(createValueInput(values, 'pair')).toBeUndefined()
    expect(createValueInput(values, 'missing')).toBeUndefined()
  })
})
