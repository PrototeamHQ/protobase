import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Dialog, Input, Select, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/A search from two characters and a reason', parameters: { layout: 'fullscreen' } } satisfies Meta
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
  { id: 'u-ann', name: 'ann@shop.example' },
  { id: 'u-bob', name: 'bob@shop.example' },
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

export const SearchFrom: StoryObj = {
  name: 'Searches from two characters, in its own words, and refuses a short reason in the browser’s (checks)',
  render: () => <AppPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    searches.length = 0
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Log in as user' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Log in as user' }))
    const search = body.getByRole('searchbox', { name: 'Their email or name' })
    expect(search).toHaveAttribute('placeholder', 'Type their email or name')
    // One character asks nothing
    await userEvent.type(search, 'a')
    await new Promise((done) => setTimeout(done, 400))
    expect(searches).toEqual([])
    // Nothing picked says so in the app's words
    await userEvent.type(body.getByRole('textbox', { name: /Reason/ }), 'Too short')
    await userEvent.click(body.getByRole('button', { name: 'Log in as user' }))
    expect(await body.findByText('Pick the person from the app’s users')).toBeVisible()
    // A reason too short is refused as the browser says it; the browser says nothing of text a script typed, which
    // no person edited, and then Protobase's words stand in
    const reason = body.getByRole('textbox', { name: /Reason/ }) as HTMLTextAreaElement
    expect(reason).toHaveAttribute('minlength', '10')
    expect(body.getByText(reason.validationMessage || 'Use at least 10 characters')).toBeVisible()
    await userEvent.type(search, 'n')
    await waitFor(() => expect(searches).toEqual([expect.objectContaining({ q: 'an' })]))
  },
}
