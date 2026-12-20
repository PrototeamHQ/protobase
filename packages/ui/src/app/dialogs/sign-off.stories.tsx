import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Checklist, Dialog, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Sign-off', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Signing off a release: Approve is held until every detail is ticked, so only a full sign-off goes out
const releases = resource('releases')
  .table('releases')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), approved: f.boolean() })
  .primaryKey((r) => r.id)
const model = releases.toModel()

const tree = dialog('sign_off', Dialog({ title: 'Sign off', submitDisabled: 'NOT @form.valid', children: Checklist({ name: 'checked', label: false, help: 'Tick each detail you confirm.', choices: ['Tests pass', 'Docs updated'], all: true }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'sign_off', resource: 'releases', tree, reads: compileReadPlan(tree, { models: { releases: model }, root: 'releases' }).plan }]

const releasesView = view<typeof releases>('releases')
  .names({ singular: 'Release', plural: 'Releases' })
  .title((r) => r.name)
  .actions((a) => [a.flow('sign_off', { label: 'Sign off', steps: [{ dialog: 'sign_off' }, { call: 'sign-off', body: { id: '{{id}}', checked: '{{@form.checked}}' } }] })])

const ReleasePage = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [releasesView.toModel()], rows: { releases: [{ id: 1, name: 'v1.2', approved: false }] }, dialogs }).client
    return { ...base, invoke: async () => ({ ok: true }) } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/releases/1" />
    </div>
  )
}

export const SignOff: StoryObj = { name: 'Approve once every box is ticked', render: () => <ReleasePage /> }

export const SignOffChecks: StoryObj = {
  ...SignOff,
  name: 'Approve once every box is ticked (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Sign off' }))
    const box = within(await within(document.body).findByRole('dialog', { name: 'Sign off' }))
    const approve = box.getAllByRole('button').find((button) => button.getAttribute('type') === 'submit')!
    expect(approve).toBeDisabled()
    await userEvent.click(box.getByRole('checkbox', { name: 'Tests pass' }))
    expect(approve).toBeDisabled()
    await userEvent.click(box.getByRole('checkbox', { name: 'Docs updated' }))
    await waitFor(() => expect(approve).toBeEnabled())
  },
}

