import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Dialog, Input, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Quiet, with busy words', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Renaming a device: the button reads Saving… while the call runs, and the dialog closes with no toast
const devices = resource('devices')
  .table('devices')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)
const model = devices.toModel()

const tree = dialog('rename', Dialog({ title: 'Rename device', submit: [{ when: '@form.sending', text: 'Saving…' }], children: Input({ name: 'name', label: 'Name', defaultValue: '{{name}}', required: true }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'rename', resource: 'devices', tree, reads: compileReadPlan(tree, { models: { devices: model }, root: 'devices' }).plan }]

const devicesView = view<typeof devices>('devices')
  .names({ singular: 'Device', plural: 'Devices' })
  .title((r) => r.name)
  .actions((a) => [a.flow('rename', { label: 'Rename', quiet: true, steps: [{ dialog: 'rename' }, { call: 'rename', body: { id: '{{id}}', name: '{{@form.name}}' } }] })])

let release: () => void = () => {}

const DevicePage = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [devicesView.toModel()], rows: { devices: [{ id: 1, name: 'mac-mini' }] }, dialogs }).client
    const invoke = async (_name: string, _options?: InvokeOptions) => {
      await new Promise<void>((done) => (release = done))
      return { ok: true }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/devices/1" />
    </div>
  )
}

export const Quiet: StoryObj = {
  name: 'Saving… while it runs, then no toast (checks)',
  render: () => <DevicePage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const body = within(document.body)
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Rename' }))
    const box = within(await body.findByRole('dialog', { name: 'Rename device' }))
    await userEvent.type(box.getByRole('textbox', { name: /Name/ }), '-2')
    await userEvent.click(box.getByRole('button', { name: 'Rename' }))
    expect(await box.findByRole('button', { name: /Saving…/ })).toBeVisible()
    release()
    await waitFor(() => expect(body.queryByRole('dialog', { name: 'Rename device' })).toBeNull())
    // A toast would show right after; none does
    await new Promise((done) => setTimeout(done, 400))
    expect(body.queryByText(/Rename: done/)).toBeNull()
    expect(body.queryByRole('status')).toBeNull()
  },
}
