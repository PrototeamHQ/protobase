import { QueryClient } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createClient } from '@protobase/client'
import { CreatePage, Created, FieldInput, Page, Section, Show, Step, Steps, Text, type LayoutNode } from '@protobase/layout'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import type { MetaData } from '../../data/meta-data'
import { ToastProvider } from '../../toasts/toast-provider'
import { RenderNode } from '../pages/render-node'
import { Router } from '../router'
import { CreateSessionProvider, type CreateSession } from './create-session'
import { RecordFormProvider, type RecordForm } from './record-form'

// A create form's tree draws its fields from the form around it, decides its conditions on what the form holds, and
// shows the step its address names.

const meta = { resources: {}, views: {}, permissions: {}, pages: {} } as unknown as MetaData

const form = (values: Record<string, unknown>, refused: string[] = []): RecordForm => ({
  values,
  data: {},
  refused: new Set(refused),
  input: (name, shown) => <label>{`${shown?.label ?? name} [${String(values[name] ?? '')}]`}</label>,
  answered: () => undefined,
  fill: () => undefined,
})

const session: CreateSession = { resource: 'machines', stepPath: (step) => `/machines/new${step === undefined ? '' : `/${step}`}`, noun: 'Machine', collection: 'Machines', saving: false, onSubmit: () => undefined, onCancel: () => undefined }

const drawn = (tree: LayoutNode, { values = {}, url = '/machines/new', inForm = true }: { values?: Record<string, unknown>; url?: string; inForm?: boolean } = {}) => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const node = <RenderNode node={tree} />
  const html = renderToStaticMarkup(
    <ApiProvider client={createClient({ fetch })} queryClient={new QueryClient()}>
      <MetaContext.Provider value={meta}>
        <Router initialUrl={url}>
          <ToastProvider>
            {inForm ? (
              <CreateSessionProvider value={{ ...session, step: /^\/machines\/new\/(\w+)/.exec(url)?.[1] }}>
                <RecordFormProvider value={form(values)}>{node}</RecordFormProvider>
              </CreateSessionProvider>
            ) : (
              node
            )}
          </ToastProvider>
        </Router>
      </MetaContext.Provider>
    </ApiProvider>,
  )
  expect(fetch).not.toHaveBeenCalled()
  return html
}

const machine = CreatePage({
  title: 'Set up a machine',
  submit: 'Set it up',
  children: [
    Section({ title: 'The machine', children: [FieldInput({ source: 'name' }), FieldInput({ source: 'os_type', label: 'OS type' })] }),
    Show({ when: "@form.os_type = 'windows'", fallback: Text({ children: 'Nothing more for Linux' }), children: FieldInput({ source: 'unattended' }) }),
  ],
})

describe('a create form drawn from its tree', () => {
  it("draws its heading, its buttons' labels and each field through the form, with its own label", () => {
    const html = drawn(machine, { values: { name: 'web1', os_type: 'linux' } })
    expect(html).toContain('Set up a machine')
    expect(html).toContain('Set it up')
    expect(html).toContain('The machine')
    expect(html).toContain('name [web1]')
    expect(html).toContain('OS type [linux]')
  })

  it('decides a condition on what the form holds', () => {
    expect(drawn(machine, { values: { os_type: 'linux' } })).toContain('Nothing more for Linux')
    const windows = drawn(machine, { values: { os_type: 'windows' } })
    expect(windows).toContain('unattended []')
    expect(windows).not.toContain('Nothing more for Linux')
  })

  it('says where it cannot draw, outside a create page', () => {
    expect(drawn(Page({ title: 'Home', children: FieldInput({ source: 'name' }) }), { inForm: false })).toContain('The field name draws only on a create page or a record page.')
    expect(drawn(machine, { inForm: false })).toContain('CreatePage draws only on a create page.')
  })
})

describe('steps', () => {
  it('spaces adjacent fields together on the page and in a step', () => {
    const fields = [FieldInput({ source: 'name' }), FieldInput({ source: 'user' })]
    const labels = '<label>name []</label><label>user []</label>'
    expect(drawn(CreatePage({ children: fields }))).toContain(`<div class="form-fields flex flex-col">${labels}</div>`)
    const step = Step({ name: 'machine', label: 'The machine', children: fields })
    expect(drawn(CreatePage({ children: Steps({ children: step }) }))).toContain(`<div class="form-fields flex flex-col" data-in-step="true">${labels}</div>`)
  })

  it('keeps conditional sections and fields as siblings without an empty row after them', () => {
    const page = CreatePage({
      children: [
        FieldInput({ source: 'name' }),
        Show({ when: "@form.os_type = 'desktop'", children: FieldInput({ source: 'user' }), fallback: Section({ title: 'Access', children: FieldInput({ source: 'password' }) }) }),
        Created({ title: 'Done' }),
      ],
    })
    expect(drawn(page, { values: { os_type: 'desktop' } })).toContain('<label>name []</label><label>user []</label></div>')
    const other = drawn(page, { values: { os_type: 'linux' } })
    expect(other).toContain('<label>name []</label><section')
    expect(other).toContain('</section></div>')
  })

  const stepped = CreatePage({
    children: Steps({
      children: [
        Step({ name: 'machine', label: 'The machine', children: FieldInput({ source: 'name' }) }),
        Step({ name: 'disks', label: 'Disks', children: FieldInput({ source: 'disk_gib' }) }),
        Step({ name: 'access', label: 'Access', children: FieldInput({ source: 'password' }) }),
      ],
    }),
  })

  it('shows the first step at the create address, links to every step and to the next', () => {
    const html = drawn(stepped, { url: '/machines/new?name=web1' })
    expect(html).toContain('<div class="contents"><div class="form-fields flex flex-col" data-in-step="true"><label>name [')
    // The other steps are drawn hidden, so what they ask holds wherever Create is pressed
    expect(html).toContain('<div hidden=""><div class="form-fields flex flex-col" data-in-step="true"><label>disk_gib [')
    expect(html).toContain('href="/machines/new/disks"')
    expect(html).toContain('href="/machines/new/access"')
    expect(html).toContain('aria-current="step"')
    expect(html).toContain('Step 1 of 3: The machine')
    expect(html).toContain('>Next</a>')
    expect(html).not.toContain('>Back</a>')
  })

  it('shows the step its address names, with a link back and none further after the last', () => {
    const html = drawn(stepped, { url: '/machines/new/access' })
    expect(html).toContain('<div class="contents"><div class="form-fields flex flex-col" data-in-step="true"><label>password [')
    expect(html).toContain('<div hidden=""><div class="form-fields flex flex-col" data-in-step="true"><label>name [')
    expect(html).toContain('Step 3 of 3: Access')
    expect(html).toContain('>Back</a>')
    expect(html).not.toContain('>Next</a>')
  })

  it('says so for a step it does not have', () => {
    expect(drawn(stepped, { url: '/machines/new/nope' })).toContain('This form has no step called nope.')
  })
})
