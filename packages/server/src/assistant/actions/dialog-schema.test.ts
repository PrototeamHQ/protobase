import { describe, expect, it } from 'vitest'
import { dialogSchema, datePattern, emailPattern, numberPattern } from './dialog-schema'
import type { DialogInput } from './dialog-walk'

const input = (name: string, rest: Partial<DialogInput> = {}): DialogInput => ({ name, block: 'Input', type: 'text', label: name, required: false, settled: true, when: [], ...rest })

describe('dialogSchema', () => {
  it("titles each input by its label, checks its type with a pattern, offers its choices as an enum and its default as an example", () => {
    const schema = dialogSchema([
      input('name', { label: 'Type Shop to confirm', required: true, help: 'The app is gone for good after 30 days.' }),
      input('cc', { type: 'email' }),
      input('seats', { type: 'number', default: 3 }),
      input('issued_on', { type: 'date', default: '2026-12-19' }),
      input('plan', { block: 'Segmented', choices: [{ id: 'pro', name: 'Pro' }, { id: 'free', name: 'free' }] }),
    ], 'en')
    expect(schema).toEqual({
      type: 'object',
      properties: {
        name: { type: 'string', title: 'Type Shop to confirm', description: 'The app is gone for good after 30 days.' },
        cc: { type: 'string', format: 'email', pattern: emailPattern, title: 'cc' },
        seats: { type: ['string', 'number'], pattern: numberPattern, title: 'seats', default: 3, examples: [3] },
        issued_on: { type: 'string', format: 'date', pattern: datePattern, title: 'issued_on', default: '2026-12-19', examples: ['2026-12-19'] },
        plan: { type: 'string', enum: ['pro', 'free'], title: 'plan', description: 'Choices: pro (Pro).' },
      },
      required: ['name'],
      additionalProperties: false,
    })
  })

  it('needs no answer to an input a Show may hide, and says when its choices wait for a read', () => {
    const schema = dialogSchema([input('vat', { required: true, when: ["kind = 'b2b'"] }), input('from', { block: 'Select', shows: 'sales@shop.example' })], 'en')
    expect(schema.required).toEqual([])
    expect(schema.properties.vat).toMatchObject({ description: "Asked only while kind = 'b2b' holds." })
    expect(schema.properties.from).toMatchObject({ type: ['string', 'number'], description: expect.stringContaining('Shows "sales@shop.example" until another is chosen') })
  })

  it('needs an answer to a required input whose default is empty, and to one whose default comes from a read, and asks nothing hidden', () => {
    const schema = dialogSchema([input('name', { required: true, default: '' }), input('to', { default: 'ap@acme.example', settled: false }), input('reason', { required: true, hidden: true })], 'nl')
    expect(schema.required).toEqual(['name', 'to'])
    expect(Object.keys(schema.properties)).toEqual(['name', 'to'])
    expect(schema.properties.to).toMatchObject({ description: 'De standaardwaarde, "ap@acme.example", komt uit het record of een lezing: geef die door, of een andere waarde.' })
  })

  it("says what a Select shows only while no default replaces it, and that a shown value none of its choices is no answer", () => {
    const select = (rest: Partial<DialogInput>) => dialogSchema([input('from', { block: 'Select', choices: [{ id: 'new', name: 'new' }], shows: 'legacy', ...rest })], 'en').properties.from
    expect(select({})).toMatchObject({ description: 'Shows "legacy", which is none of its choices and no answer: answer with one of its choices.' })
    expect(select({ shows: 'new' })).toMatchObject({ description: 'Shows "new" until another is chosen; that is no answer: pass it to answer with it.' })
    expect(select({ default: 'new' })).not.toHaveProperty('description')
    expect(select({ default: '' })).not.toHaveProperty('description')
  })

  it("names a shown choice by its own id, so the answer it suggests is one of the enum's", () => {
    const schema = dialogSchema([input('count', { block: 'Select', choices: [{ id: 1, name: 'One' }], shows: '1' })], 'en')
    expect(schema.properties.count).toMatchObject({ enum: [1], description: expect.stringContaining('Shows 1 until another is chosen') })
  })

  it('offers no default a read that waits for an answer has yet to fill, and needs an answer to it', () => {
    const schema = dialogSchema([input('to', { type: 'email', default: '{{email}}', settled: false, waits: true })], 'en')
    expect(schema.required).toEqual(['to'])
    expect(schema.properties.to).not.toHaveProperty('default')
    expect(schema.properties.to).not.toHaveProperty('examples')
    expect(schema.properties.to).toMatchObject({ description: 'Its default comes from a read of the answers before it, so it is not known yet: answer it.' })
  })

  it('takes an answer the email, number and date patterns of the browser take', () => {
    expect(['2026-12-19', '19-12-2026', '2026-12-19T10:00:00Z'].map((value) => new RegExp(datePattern).test(value))).toEqual([true, false, false])
    expect(['ann@shop.example', 'a b@shop'].map((value) => new RegExp(emailPattern).test(value))).toEqual([true, false])
    expect(['12', '-1.5', '.5', '1e3', 'twelve', ''].map((value) => new RegExp(numberPattern).test(value))).toEqual([true, true, true, true, false, false])
  })
})
