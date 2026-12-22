/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { countedText, isCountedText } from './counted-text'
import { CreatePage } from './create-page'
import { createPageProblems } from './check-create-page'
import { Checklist, Input } from './form-inputs'
import { Form } from './page-form'
import { renderText } from './text/render-text'

describe('countedText', () => {
  const button = { one: 'Import VM', other: 'Import # VMs' }

  it('says one for one or none yet, and the count for several', () => {
    expect(countedText(button, 1)).toBe('Import VM')
    expect(countedText(button, 3)).toBe('Import 3 VMs')
    expect(countedText(button, 0)).toBe('Import VM')
    expect(countedText('Add', 4)).toBe('Add')
  })

  it('takes only a text for one and one for others', () => {
    expect(isCountedText(button)).toBe(true)
    expect(isCountedText({ one: 'a' })).toBe(false)
    expect(isCountedText({ one: 'a', other: 'b', few: 'c' })).toBe(false)
  })

  it('is a create page and a form button the checks take, which reads as the text for one', () => {
    expect(createPageProblems(<CreatePage submit={button} errorTitle="The VM was not created" cancel={false} />)).toEqual([])
    expect(createPageProblems(<CreatePage submit={{ one: 'x' } as never} />)[0]).toContain('"submit" must be')
    expect(renderText(<Form submit={{ one: 'Add to host', other: 'Add to # hosts' }} create="operations" each="host_ids"><Input name="name" label="Name" /><Checklist name="host_ids" label="Hosts" choices={['a']} /></Form>)).toContain('**Add to host**')
  })
})
