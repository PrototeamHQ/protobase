import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, Input, Page, Text, compileReadPlan, dialog, page, type DialogModel } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A New app flow: its dialog asks for the name, the first call makes the app, and the next connects its repository.
// When the code host refuses the repository, the flow ends in the app's words, with a link to the app made.

const meta = { title: 'Composed pages/A flow that ends in its own words', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const apps = page(
  'apps',
  Page({ title: 'Apps', children: Action({ name: 'new_app' }) }),
  {
    actions: (a) => [
      a.flow('new_app', {
        label: 'New app',
        steps: [
          { dialog: 'new_app' },
          { call: 'create-app', name: 'app', body: { name: '{{@form.name}}' } },
          { call: 'connect-repo', body: { app: '{{@data.app.id}}' }, failed: { text: '{{@form.name}} is created, but its repository was not connected', link: 'Open its page', to: { kind: 'page', page: 'app', params: { app: '{{@data.app.id}}' } } } },
        ],
      }),
    ],
  },
).toModel()
const appPage = page('app', Page({ title: 'App', params: ['app'], children: Text({ children: 'The app {{@params.app}}' }) })).toModel()

const asked = dialog('new_app', Dialog({ title: 'New app', children: Input({ name: 'name', label: 'Name', required: true }) })).toModel()
const dialogs: DialogModel[] = [{ ...asked, reads: compileReadPlan(asked.tree, { models: {} }).plan }]

/** What each call was sent, in order. */
const calls: string[] = []

const Console = () => {
  const [client] = useState(() => {
    calls.length = 0
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...apps, reads: compileReadPlan(apps.tree, { models: {} }).plan }, { ...appPage, reads: compileReadPlan(appPage.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string) => {
      calls.push(name)
      if (name === 'create-app') return { id: 'a7' }
      throw new Error('The code host refused the repository')
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/apps" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "A later call's refusal ends the flow in the app's words, with a link to what was made (checks)",
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(document.body)
    await userEvent.click(await canvas.findByRole('button', { name: 'New app' }))
    const form = within(await body.findByRole('dialog', { name: 'New app' }))
    await userEvent.type(form.getByRole('textbox', { name: 'Name' }), 'Shop')
    await userEvent.click(form.getByRole('button', { name: 'New app' }))
    // The notice slides in as the dialog closes
    await waitFor(() => expect(body.getByText('Shop is created, but its repository was not connected')).toBeVisible())
    expect(body.getByText('The code host refused the repository')).toBeVisible()
    await waitFor(() => expect(body.queryByRole('dialog', { name: 'New app' })).toBeNull())
    expect(calls).toEqual(['create-app', 'connect-repo'])
    await userEvent.click(body.getByRole('button', { name: 'Open its page' }))
    expect(await canvas.findByText('The app a7')).toBeVisible()
  },
}
