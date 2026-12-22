/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { Text } from './elements'
import { CodeBlock } from './copy-blocks'
import { pageFindings } from './check-page'
import { structureProblems } from './check-structure'
import { createPageFindings } from './check-create-page'
import { CreatePage, FieldInput } from './create-page'
import { Checklist, FunctionCall, Input, RecordInput } from './form-inputs'
import type { LayoutNode } from './node'
import { Answered, Form } from './page-form'
import { renderText } from './text/render-text'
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

  it("names a slot of its body or a FunctionCall's that it does not have, and a read-only field a create sends", () => {
    const misspelled = (
      <Form submit="Invite" call="invite_user" body={{ email: '{{@form.emial}}' }}>
        <Input name="email" label="Email" type="email" />
      </Form>
    )
    expect(problems(misspelled).join('\n')).toMatch(/body: .*emial/)
    const called = (
      <Form submit="Set up" call="set_up_app">
        <Input name="name" label="Name" />
        <FunctionCall name="check" function="set_up_app" label="Check" body={{ app: '{{@form.nmae}}' }} />
      </Form>
    )
    expect(problems(called).join('\n')).toMatch(/body: .*nmae/)
    const readOnly = (
      <Form submit="Add" create="operations" body={{ id: 5, name: '{{@form.name}}' }}>
        <Input name="name" label="Name" />
      </Form>
    )
    expect(problems(readOnly)).toContainEqual(expect.stringContaining('body: "id" is read-only on operations, which the API sets itself'))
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

  it('makes its records one by one and opens them, only with each and create', () => {
    const hosts = <Checklist name="host_ids" label="Hosts" choices={['1', '2']} />
    const oneByOne = (
      <Form submit={{ one: 'Add', other: 'Add to # hosts' }} create="operations" each="host_ids" oneByOne openMade errorTitle="Not every host was asked" body={{ kind: 'pool', host_id: '{{@form.host_ids}}' }}>
        {hosts}
      </Form>
    )
    expect(problems(oneByOne)).toEqual([])
    expect(problems(<Form submit="Add" create="operations" oneByOne body={{ kind: 'pool' }}>{hosts}</Form>)).toEqual([expect.stringContaining('oneByOne makes the records of each item one after another; name the input with each')])
    expect(problems(<Form submit="Ask" call="invite_user" openMade>{hosts}</Form>)).toEqual([expect.stringContaining('openMade opens the records the form made; it goes with create')])
    expect(problems(<Form submit="Add" create="operations" openMade go="https://example.com/done" body={{ kind: 'pool' }}>{hosts}</Form>)).toEqual([expect.stringContaining('openMade and go both say where the form goes once sent; keep one')])
  })

  it('picks records of a resource the app has, by one key, and is left out for a caller who may not read them', () => {
    const form = (
      <Form submit="Add" create="operations" each="host_ids" body={{ kind: 'pool', host_id: '{{@form.host_ids}}' }}>
        <RecordInput name="host_ids" label="Hosts" resource="hosts" multiple required />
      </Form>
    )
    expect(problems(form)).toEqual([])
    expect(problems(<Form submit="Add" call="invite_user"><RecordInput name="who" label="Who" resource="people" /></Form>)).toEqual(['<Page> › <Form> › <RecordInput resource="people" name="who">: unknown resource "people"'])
    expect(renderText(<RecordInput name="host_ids" label="Hosts" resource="hosts" />)).toContain('Hosts')
    const reader = (models: CallerAccess['models']): CallerAccess => ({ models, permissions: { operations: { create: true, update: true } }, actions: () => new Set() })
    expect(JSON.stringify(prunePage(page(form), [], reader(models))?.tree)).toContain('RecordInput')
    expect(JSON.stringify(prunePage(page(form), [], reader({ operations: models.operations }))?.tree)).not.toContain('RecordInput')
  })

  it('is checked by a function the app has, and loses the checks for a caller who may not call them', () => {
    const checked = <Form submit="Invite" call="invite_user" validate="set_up_app"><Input name="email" label="Email" /></Form>
    expect(problems(checked)).toEqual([])
    expect(problems(<Form submit="Invite" call="invite_user" validate="check_invite"><Input name="email" label="Email" /></Form>)).toEqual([expect.stringContaining('validate: no function "check_invite"')])
    const only = (functions: string[]): CallerAccess => ({ models, permissions: {}, actions: () => new Set(), functions: (name) => functions.includes(name) })
    expect(JSON.stringify(prunePage(page(checked), [], only(['invite_user', 'set_up_app'])))).toContain('"validate"')
    expect(JSON.stringify(prunePage(page(checked), [], only(['invite_user'])))).not.toContain('"validate"')
  })

  it("links each record made with the record a relation field of it points at, a field it must have", () => {
    const pool = (madeWith: string) => <Form submit="Add" create="operations" each="host_ids" madeWith={madeWith} body={{ kind: 'pool', host_id: '{{@form.host_ids}}' }}><Checklist name="host_ids" label="Hosts" choices={['1']} /></Form>
    expect(problems(pool('name'))).toEqual([expect.stringContaining('madeWith: "name" is no relation field of operations')])
    expect(problems(<Form submit="Ask" call="invite_user" madeWith="host_id"><Input name="email" label="Email" /></Form>)).toEqual([expect.stringContaining('madeWith names a field of the records the form makes')])
  })

  it('takes the records a function works out for each item, in place of a body', () => {
    const hosts = <Checklist name="host_ids" label="Hosts" choices={['1']} />
    expect(problems(<Form submit="Add" create="operations" each="host_ids" bodiesFrom="set_up_app">{hosts}</Form>)).toEqual([])
    expect(problems(<Form submit="Add" create="operations" bodiesFrom="set_up_app">{hosts}</Form>)).toEqual([expect.stringContaining('bodiesFrom works out a record for each item; name the input with each')])
    expect(problems(<Form submit="Add" create="operations" each="host_ids" bodiesFrom="set_up_app" body={{ kind: 'x' }}>{hosts}</Form>)).toEqual([expect.stringContaining('body and bodiesFrom both say what the records hold')])
    expect(problems(<Form submit="Add" create="operations" each="host_ids" bodiesFrom="work_out">{hosts}</Form>)).toEqual([expect.stringContaining('bodiesFrom: no function "work_out"')])
  })

  it('starts a call over, emptying inputs of its form', () => {
    const call = (clears: string[]) => <Form submit="Import" call="invite_user"><Input name="address" label="Host" /><FunctionCall name="session" function="invite_user" label="Connect" again={{ label: 'Connect to another host', clears }} /></Form>
    expect(problems(call(['address']))).toEqual([])
    expect(problems(call(['adress']))).toEqual([expect.stringContaining('again.clears: "adress" names no input of the form')])
  })

  it("sends a secret input's value only in its body and a FunctionCall's, and shows it nowhere", () => {
    const form = (text: string) => (
      <Form submit="Connect" call="invite_user" body={{ password: '{{@form.password}}' }}>
        <Input name="password" label="Password" type="secret" />
        <FunctionCall name="session" function="invite_user" label="Connect" body={{ password: '{{@form.password}}' }} />
        <Text>{text}</Text>
      </Form>
    )
    expect(problems(form('Connecting'))).toEqual([])
    expect(problems(form('You typed {{@form.password}}'))).toEqual(['<Page> › <Form>: @form.password reads the secret input "password", whose value only the form\'s body and a <FunctionCall>\'s body get'])
  })

  it("takes a checklist's boxes from a function, page by page, with no search and no all", () => {
    const listed = (choices: object, all = false) => (
      <Form submit="Import" create="operations" each="vms" body={{ kind: '{{@form.vms}}' }}>
        <Checklist name="vms" label="VMs" choices={choices as never} all={all} />
      </Form>
    )
    expect(problems(listed({ function: 'invite_user', query: { session: 's' } }))).toEqual([])
    expect(problems(listed({ function: 'nope' }))).toEqual(['<Page> › <Form> › <Checklist name="vms">: choices: no function "nope"; add functions/nope.ts'])
    expect(problems(listed({ function: 'invite_user', search: 'q' }))).toEqual(['<Page> › <Form> › <Checklist name="vms">: choices: a checklist\'s function answers its boxes in pages, with no search'])
    expect(problems(listed({ function: 'invite_user' }, true))).toEqual(['<Page> › <Form> › <Checklist name="vms">: all: a checklist whose boxes come in pages cannot ask for every box'])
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
