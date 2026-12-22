import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { Checklist, Form, page, Page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form one by one', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Importing machines one at a time: each import is its own record, so one the server refuses leaves the others made
const imports = resource('vm_imports')
  .table('vm_imports')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)

const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: { one: 'Import VM', other: 'Import # VMs' },
      create: 'vm_imports',
      each: 'vms',
      oneByOne: true,
      openMade: true,
      errorTitle: 'Not every VM was imported',
      body: { name: '{{@form.vms}}' },
      children: Checklist({ name: 'vms', label: 'VMs', required: true, choices: ['web1', 'db1', 'mail1'] }),
    }),
  }),
)

const Lab = ({ refuse }: { refuse?: string }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [imports.toModel()],
      views: [view<typeof imports>('vm_imports').names({ singular: 'Import', plural: 'Imports' }).toModel()],
      pages: [importVms.toModel()],
      rows: { vm_imports: [] },
      beforeWrite: (_resource, row) => {
        if (row.name === refuse) throw new ApiError({ type: 'urn:protobase:problem:conflict', title: 'Conflict', status: 409, detail: `${refuse} is still running` })
      },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/import-vms" workspace="Ana's lab" />
    </div>
  )
}

export const PartlyMade: StoryObj = { name: 'One refused, the others made', render: () => <Lab refuse="db1" /> }

export const PartlyMadeChecks: StoryObj = {
  ...PartlyMade,
  name: 'One refused, the others made (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const name of ['web1', 'db1', 'mail1']) await userEvent.click(await canvas.findByRole('checkbox', { name }))
    await userEvent.click(canvas.getByRole('button', { name: 'Import 3 VMs' }))
    // The first was made before the second was refused, and the third was not tried
    expect(await canvas.findByText('Not every VM was imported')).toBeVisible()
    expect(canvas.getByText('db1 is still running')).toBeVisible()
    expect(canvas.getByRole('link', { name: /web1/ })).toBeVisible()
    expect(canvas.queryByRole('link', { name: /mail1/ })).toBeNull()
  },
}

export const AllMade: StoryObj = { name: 'Several made open their list', render: () => <Lab /> }

export const AllMadeChecks: StoryObj = {
  ...AllMade,
  name: 'Several made open their list (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'web1' }))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'db1' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Import 2 VMs' }))
    expect(await canvas.findByRole('heading', { name: 'Imports' })).toBeVisible()
  },
}

export const OneMade: StoryObj = { name: 'One made opens it', render: () => <Lab /> }

export const OneMadeChecks: StoryObj = {
  ...OneMade,
  name: 'One made opens it (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'mail1' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Import VM' }))
    await waitFor(() => expect(canvas.queryByRole('heading', { name: 'Import VMs' })).toBeNull())
    expect(await canvas.findByRole('heading', { name: 'mail1' })).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...PartlyMadeChecks, name: 'On a phone', tags: ['play', 'phone'] }
