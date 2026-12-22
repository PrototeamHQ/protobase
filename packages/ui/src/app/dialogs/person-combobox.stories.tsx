import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Dialog, Input, Select, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/A person picked in a combobox', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Log in as one of an app's users: a search box in the app's own words that asks from two characters, a pick left out
// said in the app's words, and a reason of at least ten characters, refused in the browser's own words

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)
const model = apps.toModel()

const tree = dialog(
  'log_in_as',
  Dialog({
    title: 'Log in as user',
    children: [
      Select({
        name: 'user',
        label: 'Person',
        required: true,
        requiredText: 'Pick the person from the app’s users',
        combobox: true,
        none: 'No user matches',
        choices: { function: 'app-users', query: { app: '{{id}}' }, search: 'q', searchFrom: 2, searchLabel: 'Their email or name', searchPlaceholder: 'Type their email or name' },
      }),
      Input({ name: 'reason', label: 'Reason', type: 'multiline', required: true, minLength: 10 }),
    ],
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'log_in_as', resource: 'apps', tree, reads: compileReadPlan(tree, { models: { apps: model }, root: 'apps' }).plan }]

const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .title((r) => r.name)
  .actions((a) => [a.flow('log_in_as', { label: 'Log in as user', steps: [{ dialog: 'log_in_as' }, { call: 'log-in-as', body: { id: '{{id}}', user: '{{@form.user}}', reason: '{{@form.reason}}' } }] })])

const users = [
  { id: 'u-ann', name: 'ann@shop.example', description: 'Ann Lee · admin' },
  { id: 'u-bob', name: 'bob@shop.example', description: 'Bob Stone · member' },
]

/** What the page asked the users function. */
const searches: Array<Record<string, string>> = []

const AppPage = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [appsView.toModel()], rows: { apps: [{ id: 3, name: 'shop' }] }, dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'app-users') {
        const query = (options?.query ?? {}) as Record<string, string>
        searches.push(query)
        if (query.q === 'err') throw new Error('The users could not be read')
        return users.filter((user) => user.name.includes(query.q ?? ''))
      }
      return { ok: true }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/apps/3" />
    </div>
  )
}


export const Combobox: StoryObj = {
  name: 'One combobox lists the people as typed, picked with the arrows and Enter (checks)',
  render: () => <AppPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Log in as user' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Log in as user' }))
    const box = body.getByRole('combobox', { name: 'Their email or name' })
    expect(box).toHaveAttribute('aria-autocomplete', 'list')
    // A refused send moves the focus to what it refuses
    await userEvent.click(body.getByRole('button', { name: 'Log in as user' }))
    await waitFor(() => expect(document.activeElement).toBe(box))
    // One character opens no list
    await userEvent.type(box, 'a')
    await new Promise((done) => setTimeout(done, 400))
    expect(body.queryByRole('listbox')).toBeNull()
    await userEvent.type(box, 'zz')
    expect(await within(await body.findByRole('listbox')).findByText('No user matches')).toBeVisible()
    await userEvent.clear(box)
    await userEvent.type(box, 'err')
    expect(await body.findByText('The users could not be read')).toBeVisible()
    expect(body.queryByRole('listbox')).toBeNull()
    await userEvent.clear(box)
    await userEvent.type(box, 'an')
    const list = within(await body.findByRole('listbox'))
    expect(await list.findByRole('option', { name: /ann@shop\.example/ })).toHaveTextContent('Ann Lee · admin')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await waitFor(() => expect(box).toHaveValue('ann@shop.example'))
  },
}
