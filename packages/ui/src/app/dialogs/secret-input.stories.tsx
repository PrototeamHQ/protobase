import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Dialog, Input, Text, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Secret input', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Setting a key on a project: its name and its value, a secret, which only the call of the dialog's button gets; the
// call after the next dialog gets the name alone

const projects = resource('projects')
  .table('projects')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)
const model = projects.toModel()

const setKey = dialog(
  'set_key',
  Dialog({
    title: 'Set a key',
    children: [Input({ name: 'key_name', label: 'Name' }), Input({ name: 'value', type: 'secret', label: 'Value', required: true })],
  }),
).toModel().tree
const saved = dialog('key_saved', Dialog({ title: 'Key saved', children: [Text({ children: 'Saved for {{name}}.' })] })).toModel().tree
const planned = (name: string, tree: DialogModel['tree']): DialogModel => ({ name, resource: 'projects', tree, reads: compileReadPlan(tree, { models: { projects: model }, root: 'projects' }).plan })
const dialogs = [planned('set_key', setKey), planned('key_saved', saved)]

const projectsView = view<typeof projects>('projects')
  .names({ singular: 'Project', plural: 'Projects' })
  .title((r) => r.name)
  .actions((a) => [
    a.flow('set_key', {
      label: 'Set a key',
      steps: [{ dialog: 'set_key' }, { call: 'set-key', body: { id: '{{id}}', name: '{{@form.key_name}}', value: '{{@form.value}}' } }, { dialog: 'key_saved' }, { call: 'key-noted', body: { name: '{{@form.key_name}}', value: '{{@form.value}}' } }],
    }),
  ])

/** What each call posted, by the call. */
const posts: Record<string, unknown> = {}

const ProjectPage = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [projectsView.toModel()], rows: { projects: [{ id: 4, name: 'shop' }] }, dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      posts[name] = options?.body
      return { ok: true }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/projects/4" />
    </div>
  )
}

const open = async (canvasElement: HTMLElement, title: string) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Set a key' }))
  return within(await within(document.body).findByRole('dialog', { name: title }))
}

/** The dialog as it opens. */
export const SetKey: StoryObj = { name: 'Set a key', render: () => <ProjectPage />, play: async ({ canvasElement }) => void (await open(canvasElement, 'Set a key')) }

export const Checks: StoryObj = {
  render: () => <ProjectPage />,
  name: "A secret is masked, kept from the next dialog and gone when the dialog opens again (checks)",
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    let form = await open(canvasElement, 'Set a key')
    const value = form.getByRole('textbox', { name: 'Value' })
    expect(value).toHaveAttribute('autocomplete', 'off')
    expect(getComputedStyle(value).getPropertyValue('-webkit-text-security')).toBe('disc')
    // Closed and opened again, nothing typed in it is kept
    await userEvent.type(value, 'sk-draft')
    await userEvent.click(form.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
    form = await open(canvasElement, 'Set a key')
    expect(form.getByRole('textbox', { name: 'Value' })).toHaveValue('')
    // Its own button's call gets it
    await userEvent.type(form.getByRole('textbox', { name: 'Name' }), 'API_KEY')
    await userEvent.type(form.getByRole('textbox', { name: 'Value' }), 'sk-12345678')
    await userEvent.click(form.getByRole('button', { name: 'Set a key' }))
    const next = within(await within(document.body).findByRole('dialog', { name: 'Key saved' }))
    expect(posts['set-key']).toEqual({ id: 4, name: 'API_KEY', value: 'sk-12345678' })
    expect(next.getByText('Saved for shop.')).toBeVisible()
    // The steps after it hold the name alone, so a call there that asked for the secret, which the server's check of
    // the flow refuses, gets none
    await userEvent.click(next.getByRole('button', { name: 'Set a key' }))
    await waitFor(() => expect(posts['key-noted']).toMatchObject({ name: 'API_KEY' }))
    expect(JSON.stringify(posts['key-noted'])).not.toContain('sk-12345678')
  },
}
