import { describe, expect, it } from 'vitest'
import { f } from './fields'
import { formTemplate, type FormTemplateInput } from './form-template'
import { resource } from './resource'

const requests = resource('contact_requests')
  .table('contact_requests')
  .fields({ id: f.integer().readOnly(), name: f.text(), email: f.text(), message: f.text(), handled: f.boolean() })
  .primaryKey((r) => r.id)

const target = { resource: 'contact_requests' }

describe('form templates', () => {
  it('keeps the fields in order, five submissions a minute unless told otherwise', () => {
    const { model } = formTemplate<typeof requests>('contact', { target: { ...target, fields: ['name', 'email', 'message'] }, access: 'public', thanks: 'Thanks!' })
    expect(model).toEqual({ name: 'contact', target: { ...target, fields: ['name', 'email', 'message'] }, access: 'public', thanks: 'Thanks!', perMinute: 5 })
  })

  it('takes only fields the resource has', () => {
    // @ts-expect-error phone is no field of the resource
    formTemplate<typeof requests>('contact', { target: { ...target, fields: ['phone'] }, access: 'public', thanks: 'Thanks!' })
    // @ts-expect-error nor can it be left out
    formTemplate<typeof requests>('contact', { target: { ...target, omit: ['phone'] }, access: 'public', thanks: 'Thanks!' })
  })

  it('refuses what cannot be served', () => {
    const form = (input: Partial<FormTemplateInput>, name = 'contact') => () => formTemplate(name, { target, access: 'public', thanks: 'Thanks!', ...input })
    expect(form({ access: 'signed_in' as never })).toThrow('has access "signed_in"; a form of the config is "public"')
    const layout = { type: 'FieldInput', props: { source: 'name' }, children: [] }
    expect(form({}, 'Contact us')).toThrow('lowercase letters, digits, - and _, not "Contact us"')
    expect(form({}, '-contact')).toThrow('not "-contact"')
    expect(form({ target: { ...target, fields: [] } })).toThrow('Form template "contact" has no fields')
    expect(form({ target: { ...target, fields: ['name', 'name'] } })).toThrow('lists the field "name" twice')
    expect(form({ target: { ...target, fields: ['name'], omit: ['email'] } })).toThrow('names both the fields it asks for and those it omits')
    expect(form({ layout, target: { ...target, omit: ['email'] } })).toThrow('has a layout, which asks for the fields it places')
    expect(form({ thanks: ' ' })).toThrow('needs a thanks text')
    expect(form({ title: '' })).toThrow('has an empty title')
    expect(form({ perMinute: 0 })).toThrow('perMinute as a positive whole number, not 0')
    expect(form({ perMinute: 1.5 })).toThrow('not 1.5')
  })
})
