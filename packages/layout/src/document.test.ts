import { describe, expect, it } from 'vitest'
import { defineBlock } from './create-node'
import { documentDefinition, isDocumentDefinition } from './document'

const Root = defineBlock<{ resource?: string; filename?: string; stored?: string }>('Root', false)

describe('documentDefinition', () => {
  it('holds the resource, filename and stored field its root names', () => {
    const definition = documentDefinition('pdf', Root({ resource: 'invoices', filename: '{{pdf_filename}}', stored: 'pdf' }))
    expect(isDocumentDefinition(definition)).toBe(true)
    expect(definition.toModel()).toEqual({ name: 'pdf', resource: 'invoices', filename: '{{pdf_filename}}', stored: 'pdf', tree: { type: 'Root', props: { resource: 'invoices', filename: '{{pdf_filename}}', stored: 'pdf' }, children: [] } })
  })

  it('refuses a name with a colon or capitals, and a root without a resource', () => {
    expect(() => documentDefinition('pdf:x', Root({ resource: 'invoices' }))).toThrow(/must start with a lowercase letter/)
    expect(() => documentDefinition('Pdf', Root({ resource: 'invoices' }))).toThrow(/must start with a lowercase letter/)
    expect(() => documentDefinition('pdf', Root({}))).toThrow('Document "pdf": <Root> names no resource')
  })
})
