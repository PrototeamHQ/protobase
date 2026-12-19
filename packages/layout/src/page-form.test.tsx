/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { Text } from './elements'
import { CodeBlock } from './copy-blocks'
import { pageFindings } from './check-page'
import { structureProblems } from './check-structure'
import { createPageFindings } from './check-create-page'
import { CreatePage, FieldInput } from './create-page'
import { Checklist, Input } from './form-inputs'
import type { LayoutNode } from './node'
import { Answered, Form } from './page-form'
import { prunePage, type CallerAccess } from './prune-page'
import { field, model } from './testing/models'
import type { ViewModel } from '@protobase/schema'

const models = {
  hosts: model('hosts', [field('id', 'integer', { readOnly: true }), field('name', 'text')]),
  operations: model('operations', [field('id', 'integer', { readOnly: true }), field('kind', 'text'), field('host_id', 'integer'), field('name', 'text')]),
}
const input = { models, actions: () => new Set<string>(), functions: new Set(['invite_user', 'set_up_app']) }
const page = (tree: LayoutNode) => ({ name: 'p', title: 'P', tree: <Page title="P">{tree}</Page> })
const problems = (tree: LayoutNode) => pageFindings(page(tree), input).problems

describe('a page form', () => {
  it("takes a dialog's inputs, calls a function, and shows its answer once sent", () => {
    const form = (
      <Form submit="Invite" call="invite_user">
        <Input name="email" label="Email" type="email" />
        <Answered title="Invited">
          <Text>{'Send them {{@data.answer.command}} for {{@form.email}}'}</Text>
          <CodeBlock source="command" />
        </Answered>
      </Form>
    )
    expect(problems(form)).toEqual([])
  })

  it('creates one record for each item an input holds, of fields the resource has', () => {
    const form = (
      <Form submit="Add" create="operations" each="host_ids" body={{ kind: 'storage.pool_add', host_id: '{{@form.host_ids}}' }}>
        <Checklist name="host_ids" label="Hosts" choices={['1', '2']} />
      </Form>
    )
    expect(problems(form)).toEqual([])
  })

  it('refuses a form that does both or neither, an unknown function, resource or field, a stray each, and a go that leaves for a path', () => {
    expect(problems(<Form submit="x" />)).toEqual(['<Page> › <Form>: a <Form> either calls a function (call) or creates records (create): give one of them'])
    expect(problems(<Form submit="x" call="nope" />)).toEqual(['<Page> › <Form>: no function "nope"; add functions/nope.ts'])
    expect(problems(<Form submit="x" create="pools" body={{}} />)).toEqual(['<Page> › <Form>: create: unknown resource "pools"'])
    expect(problems(<Form submit="x" create="operations" body={{ size: 1 }} each="hosts" />)).toEqual(['<Page> › <Form>: body: "size" is no field of operations', '<Page> › <Form>: each: "hosts" names no input of the form'])
    expect(problems(<Form submit="x" call="invite_user" go="/apps" />)[0]).toContain('go: go "/apps" is no https: or mailto: URL')
  })

  it('keeps its inputs and Answered out of a page without a form', () => {
    expect(structureProblems(page(<Input name="email" label="Email" />).tree)[0]).toContain("<Input> sits only in a dialog or a page's <Form>")
    expect(structureProblems(page(<Answered />).tree)[0]).toContain("<Answered> sits only in a page's <Form>")
    expect(structureProblems(page(<Form submit="x" call="invite_user"><Input name="email" label="Email" /></Form>).tree)).toEqual([])
  })

  it('is left out for a caller who may not call its function or create its records', () => {
    const access = (functions: string[], create: boolean): CallerAccess => ({ models, permissions: { operations: { create, update: false } }, actions: () => new Set(), functions: (name) => functions.includes(name) })
    const calling = page(<Form submit="Invite" call="invite_user"><Input name="email" label="Email" /></Form>)
    const creating = page(<Form submit="Add" create="operations" body={{ kind: 'x' }}><Input name="name" label="Name" /></Form>)
    expect(JSON.stringify(prunePage(calling, [], access(['invite_user'], false)))).toContain('"Form"')
    expect(JSON.stringify(prunePage(calling, [], access([], true)))).not.toContain('"Form"')
    expect(JSON.stringify(prunePage(creating, [], access([], true)))).toContain('"Form"')
    expect(JSON.stringify(prunePage(creating, [], access([], false)))).not.toContain('"Form"')
  })
})

describe('a create page that calls a function', () => {
  const view = { resource: 'operations', fields: {}, layout: [], actions: [] } as unknown as ViewModel
  it('reads its answer as @data, and needs the function it posts to', () => {
    const tree = (
      <CreatePage call="set_up_app" go={{ kind: 'record', resource: 'operations', key: '{{@data.answer.id}}' }}>
        <FieldInput source="name" />
      </CreatePage>
    )
    expect(createPageFindings(tree, view, input).problems).toEqual([])
    expect(createPageFindings(<CreatePage call="nope"><FieldInput source="name" /></CreatePage>, view, input).problems).toEqual(['<CreatePage>: call: no function "nope"; add functions/nope.ts'])
    expect(createPageFindings(<CreatePage go="https://example.com"><FieldInput source="name" /></CreatePage>, view, input).problems).toEqual(['<CreatePage>: answer and go follow a call: name the function it posts to with call'])
  })
})
