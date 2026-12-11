import { describe, expect, it } from 'vitest'
import { dialogSchema, emailPattern, numberPattern } from './dialog-schema'
import type { DialogInput } from './dialog-walk'

const input = (name: string, rest: Partial<DialogInput> = {}): DialogInput => ({ name, block: 'Input', type: 'text', label: name, required: false, when: [], ...rest })

describe('dialogSchema', () => {
  it("titles each input by its label, checks its type with a pattern, offers its choices as an enum and its default as an example", () => {
    const schema = dialogSchema([
      input('name', { label: 'Type Shop to confirm', required: true, help: 'The app is gone for good after 30 days.' }),
      input('cc', { type: 'email' }),
      input('seats', { type: 'number', default: '3' }),
      input('plan', { block: 'Segmented', choices: [{ id: 'pro', name: 'Pro' }, { id: 'free', name: 'free' }] }),
    ])
    expect(schema).toEqual({
      type: 'object',
      properties: {
        name: { type: 'string', title: 'Type Shop to confirm', description: 'The app is gone for good after 30 days.' },
        cc: { type: 'string', format: 'email', pattern: emailPattern, title: 'cc' },
        seats: { type: 'string', pattern: numberPattern, title: 'seats', default: '3', examples: ['3'] },
        plan: { type: 'string', enum: ['pro', 'free'], title: 'plan', description: 'Choices: pro (Pro).' },
      },
      required: ['name'],
      additionalProperties: false,
    })
  })

  it('needs no answer to an input a Show may hide, and says when its choices wait for a read', () => {
    const schema = dialogSchema([input('vat', { required: true, when: ["kind = 'b2b'"] }), input('from', { block: 'Select', shows: 'sales@shop.example' })])
    expect(schema.required).toEqual([])
    expect(schema.properties.vat).toMatchObject({ description: "Asked only while kind = 'b2b' holds." })
    expect(schema.properties.from).toMatchObject({ description: expect.stringContaining('Shows "sales@shop.example" until another is chosen') })
  })

  it('takes an answer the email and number patterns of the browser take', () => {
    expect(['ann@shop.example', 'a b@shop'].map((value) => new RegExp(emailPattern).test(value))).toEqual([true, false])
    expect(['12', '-1.5', '.5', '1e3', 'twelve', ''].map((value) => new RegExp(numberPattern).test(value))).toEqual([true, true, true, true, false, false])
  })
})
