import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Checklist, Dialog, Select, TypedConfirm, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Confirm, checklist and searched choices', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Deleting a hosted app: type its name, tick what goes with it, and choose a member to tell, from the members the
// app's function finds as you type

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), status: f.text() })
  .primaryKey((r) => r.id)
const model = apps.toModel()

const tree = dialog(
  'delete_app',
  Dialog({
    title: 'Delete this app',
    description: 'This deletes the app and everything in it.',
    children: [
      TypedConfirm({ name: 'confirm', label: "Type the app's name to delete it", value: '{{name}}' }),
      Checklist({ name: 'checked', label: 'I understand', choices: ['Its data goes too', 'Its address is freed'], all: true }),
      Select({ name: 'told', label: 'Tell', choices: { function: 'app-members', query: { app: '{{id}}' }, search: 'q' }, emptyText: 'Nobody' }),
    ],
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'delete_app', resource: 'apps', tree, reads: compileReadPlan(tree, { models: { apps: model }, root: 'apps' }).plan }]

const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .title((r) => r.name)
  .actions((a) => [a.flow('delete_app', { label: 'Delete app', variant: 'danger', steps: [{ dialog: 'delete_app' }, { call: 'delete-app', body: { id: '{{id}}', checked: '{{@form.checked}}', told: '{{@form.told}}' } }] })])

const members = [
  { id: 'u-ann', name: 'Ann Lee' },
  { id: 'u-bob', name: 'Bob Stone' },
  { id: 'u-cat', name: 'Cat Vos' },
]

/** What the page asked the members function, and what the delete posted. */
const searches: Array<Record<string, string>> = []

const AppPage = () => {
  const [posted, setPosted] = useState<unknown>()
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [appsView.toModel()], rows: { apps: [{ id: 3, name: 'shop', status: 'running' }] }, dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'app-members') {
        const query = (options?.query ?? {}) as Record<string, string>
        searches.push(query)
        return members.filter((member) => member.name.toLowerCase().includes((query.q ?? '').toLowerCase()))
      }
      if (name === 'delete-app') {
        setPosted(options?.body)
        return { deleted: true }
      }
      throw new Error(`no function ${name}`)
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/apps/3" />
      {posted !== undefined && <output aria-label="Posted">{JSON.stringify(posted)}</output>}
    </div>
  )
}

const open = async (canvasElement: HTMLElement) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Delete app' }))
  return within(await within(document.body).findByRole('dialog', { name: 'Delete this app' }))
}

/** The dialog as it opens. */
export const DeleteApp: StoryObj = { name: 'Delete an app', render: () => <AppPage />, play: async ({ canvasElement }) => void (await open(canvasElement)) }

export const Checks: StoryObj = {
  render: () => <AppPage />,
  name: 'Delete waits for the name and every box, and tells a member found by search (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement)
    // Every member first, read with the app's own key
    const tell = dialog.getByRole('combobox', { name: 'Tell' })
    await waitFor(() => expect(within(tell).getByRole('option', { name: 'Cat Vos' })).toBeInTheDocument())
    expect(searches[0]).toEqual({ app: '3' })
    // Typing searches the function once the person pauses
    await userEvent.type(dialog.getByRole('searchbox', { name: 'Search Tell' }), 'bo')
    await waitFor(() => expect(within(tell).queryByRole('option', { name: 'Cat Vos' })).toBeNull())
    expect(searches.at(-1)).toEqual({ app: '3', q: 'bo' })
    await userEvent.selectOptions(tell, 'u-bob')
    // A wrong name and a box left are refused under their inputs
    await userEvent.type(dialog.getByRole('textbox', { name: "Type the app's name to delete it" }), 'shap')
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Its data goes too' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Delete app' }))
    expect(await dialog.findByText('Type shop exactly to go on.')).toBeVisible()
    expect(dialog.getByText('Tick every box to go on.')).toBeVisible()
    expect(within(canvasElement).queryByRole('status', { name: 'Posted' })).toBeNull()
    // Put right, it posts the boxes ticked and the member chosen
    const name = dialog.getByRole('textbox', { name: "Type the app's name to delete it" })
    await userEvent.clear(name)
    await userEvent.type(name, 'shop')
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Its address is freed' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Delete app' }))
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Posted' })).toHaveTextContent('{"id":3,"checked":["Its data goes too","Its address is freed"],"told":"u-bob"}'))
  },
}
