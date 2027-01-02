import { describe, expect, it } from 'vitest'
import type { PublicForm } from '@protobase/client'
import { defaultFormPage, FieldInput, formPage, ImageOverlay, Pin } from '@protobase/layout'
import { formTree, holdsPicture } from './form-tree'

const form = (createPage?: unknown) => ({ fields: ['name', 'email'], view: { resource: 'requests', fields: {}, filters: [], layout: [], actions: [], ...(createPage !== undefined && { createPage }) } }) as unknown as PublicForm

describe('the tree of a form', () => {
  it('is its questions one under another without a layout of its own', () => {
    expect(formTree(form())).toEqual(defaultFormPage(['name', 'email']))
    expect(holdsPicture(form())).toBe(false)
  })

  it('is its layout, which may hold a picture', () => {
    const layout = formPage(ImageOverlay({ src: '/meter.svg', alt: 'A meter', children: Pin({ x: 0.5, y: 0.5, width: 0.5, label: 'Name', children: FieldInput({ source: 'name' }) }) }))
    expect(formTree(form(layout))).toBe(layout)
    expect(holdsPicture(form(layout))).toBe(true)
    expect(holdsPicture(form(formPage(FieldInput({ source: 'name' }))))).toBe(false)
  })
})
