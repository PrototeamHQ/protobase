/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { page } from './page'
import { pageFindings } from './check-page'
import { formNames, Input } from './form-inputs'
import { ItemsInput } from './items-input'
import { Form } from './page-form'
import { renderText } from './text/render-text'
import { field, model } from './testing/models'

const models = { vm_imports: model('vm_imports', [field('id', 'integer', { readOnly: true }), field('name', 'text'), field('source_id', 'text')]) }
const input = { models, actions: () => new Set<string>(), functions: new Set(['source_vms']) }
const problems = (tree: ReturnType<typeof Form>) => pageFindings({ name: 'p', title: 'P', tree: <Page title="P">{tree}</Page> }, input).problems

const form = (items: Parameters<typeof ItemsInput>[0]['items'], extra: Partial<Parameters<typeof ItemsInput>[0]> = {}) => (
  <Form submit="Import" create="vm_imports" each="vms" body={{ name: '{{@form.vms.name}}', source_id: '{{@form.vms.id}}' }}>
    <ItemsInput name="vms" label="VMs" items={items} heading="{{source_name}}" blocked="power = 'on'" blockedText="Running" {...extra}>
      <Input name="name" label="Name" defaultValue="{{source_name}}" required />
    </ItemsInput>
  </Form>
)

describe('ItemsInput', () => {
  it("is one input of its form, whose items' inputs are their own", () => {
    expect(formNames(form({ function: 'source_vms' })).inputs).toEqual(['vms'])
    expect(problems(form({ function: 'source_vms' }))).toEqual([])
    expect(problems(form('{{@data.file.vms}}'))).toEqual([])
  })

  it('needs its function, a list in a slot, and its inputs no secret', () => {
    expect(problems(form({ function: 'listed_vms' }))[0]).toContain('items: no function "listed_vms"')
    expect(() => page('p', <Page title="P">{form(['a'] as never)}</Page>).toModel()).toThrow('"items" must be')
    const secret = (
      <Form submit="Import" create="vm_imports" each="vms" body={{ name: '{{@form.vms.name}}' }}>
        <ItemsInput name="vms" label="VMs" items={{ function: 'source_vms' }}>
          <Input name="key" label="Key" type="secret" />
        </ItemsInput>
      </Form>
    )
    expect(problems(secret)).toEqual([expect.stringContaining('a secret input sits outside the ItemsInput')])
  })

  it('reads its items by POST with a body, or by a query, not both', () => {
    expect(problems(form({ function: 'source_vms', body: { session: '{{@data.session.id}}' } }))).toEqual([])
    expect(() => page('p', <Page title="P">{form({ function: 'source_vms', body: {}, query: {} })}</Page>).toModel()).toThrow('"items" must be')
  })

  it('takes with an itemKey what a list one slot holds belongs to, which a function\'s items have in their query', () => {
    expect(problems(form('{{@data.file.vms}}', { itemKey: 'id' }))).toEqual([expect.stringContaining('itemKey: name with listKey what the list belongs to')])
    expect(problems(form('{{@data.file.vms}}', { itemKey: 'id', listKey: '{{@form.nope}}' }))[0]).toContain('listKey: "@form.nope": no input of the form is named "nope"')
    expect(problems(form({ function: 'source_vms' }, { listKey: 'a' }))).toEqual([expect.stringContaining('listKey: the items of a function are another list when its query or body changes')])
    for (const listKey of ['{{@form.vms}}', 'one']) expect(problems(form('{{@data.file.vms}}', { itemKey: 'id', listKey }))).toEqual([])
    expect(problems(form({ function: 'source_vms' }, { itemKey: 'id' }))).toEqual([])
  })

  it('reads as its label over what each item asks', () => {
    expect(renderText(form({ function: 'source_vms' }))).toContain('**VMs**')
  })
})
