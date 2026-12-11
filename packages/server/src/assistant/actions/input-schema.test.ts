import type { ActionInputModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { inputsSchema } from './input-schema'

const input = (name: string, kind: ActionInputModel['kind'], rest: Partial<ActionInputModel> = {}): ActionInputModel => ({ name, kind, label: name, required: false, ...rest })

describe('inputsSchema', () => {
  it("gives each kind of input its JSON type, a checklist the record's own boxes to tick", () => {
    const schema = inputsSchema(
      [
        input('reason', 'text', { required: true, max: 200 }),
        input('hours', 'integer'),
        input('amount', 'decimal'),
        input('urgent', 'boolean', { required: true }),
        input('due', 'date'),
        input('plan', 'choice', { options: [{ value: 'pro', label: 'Pro' }], default: 'pro' }),
        input('owner', 'choice', { resource: 'users', when: "plan = 'pro'" }),
        input('checks', 'checklist', { from: 'steps' }),
      ],
      { steps: ['Backup made', 'Owner told'] },
      'en',
    )
    expect(schema.properties).toEqual({
      reason: { type: 'string', maxLength: 200, title: 'reason' },
      hours: { type: 'integer', title: 'hours' },
      amount: { type: 'string', pattern: '^-?\\d+(\\.\\d+)?$', title: 'amount' },
      urgent: { type: 'boolean', title: 'urgent' },
      due: { type: 'string', format: 'date', title: 'due' },
      plan: { type: 'string', enum: ['pro'], title: 'plan', description: 'Choices: pro (Pro).', default: 'pro', examples: ['pro'] },
      owner: { type: ['string', 'integer'], title: 'owner', description: "The key of a users record. Asked only while plan = 'pro' holds." },
      checks: { type: 'array', items: { type: 'string', enum: ['Backup made', 'Owner told'] }, minItems: 2, uniqueItems: true, title: 'checks', description: 'Tick every box: list each one.' },
    })
    expect(schema.required).toEqual(['reason', 'checks'])
  })

  it('needs no answer to a checklist asked only while a condition holds', () => {
    expect(inputsSchema([input('checks', 'checklist', { items: ['Backup made'], when: "plan = 'pro'" })], {}, 'en').required).toEqual([])
  })
})
