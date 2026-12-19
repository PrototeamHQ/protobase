import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { Dialog, Input, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Second button', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Setting an app's mail server: "Send test email" tries the host and the password as typed, a secret, before the
// dialog's own button stores them; the dialog stays open after the test, so the person can fix what it refused.

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)
const model = apps.toModel()

const mailServer = dialog(
  'mail_server',
  Dialog({
    title: 'Mail server',
    description: 'Where the app sends its mail from.',
    children: [Input({ name: 'host', label: 'Host', required: true }), Input({ name: 'password', type: 'secret', label: 'Password', required: true })],
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'mail_server', resource: 'apps', tree: mailServer, reads: compileReadPlan(mailServer, { models: { apps: model }, root: 'apps' }).plan }]

const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .title((r) => r.name)
  .actions((a) => [
    a.flow('mail_server', {
      label: 'Set mail server',
      steps: [
        { dialog: 'mail_server', buttons: [{ label: 'Send test email', calls: [{ call: 'test-mail', body: { id: '{{id}}', host: '{{@form.host}}', password: '{{@form.password}}' } }] }] },
        { call: 'set-mail', body: { id: '{{id}}', host: '{{@form.host}}', password: '{{@form.password}}' } },
      ],
    }),
  ])

/** What each call posted, in order. */
const posts: Array<{ name: string; body: unknown }> = []

// The test refuses any password but the right one, as the mail server would, naming the input
const refusal = new ApiError({ type: 'urn:protobase:problem:invalid-input', title: 'Unprocessable Content', status: 422, errors: [{ field: 'password', code: 'wrong-password', message: 'The server refused this password' }] })

const AppPage = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [appsView.toModel()], rows: { apps: [{ id: 7, name: 'shop' }] }, dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      posts.push({ name, body: options?.body })
      if (name === 'test-mail' && (options?.body as { password?: string }).password !== 'right') throw refusal
      return { ok: true }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/apps/7" />
    </div>
  )
}

/** The test gets the typed password, shows a refusal under it with the dialog open, and the dialog's own button stores what passed. */
export const SendTestEmail: StoryObj = {
  name: 'Send test email, then save (checks)',
  render: () => <AppPage />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    posts.length = 0
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Set mail server' }))
    const form = within(await within(document.body).findByRole('dialog', { name: 'Mail server' }))
    // It checks the inputs first, as the dialog's own button does
    await userEvent.click(form.getByRole('button', { name: 'Send test email' }))
    expect(posts).toEqual([])
    await userEvent.type(form.getByRole('textbox', { name: 'Host' }), 'smtp.example.com')
    await userEvent.type(form.getByRole('textbox', { name: 'Password' }), 'wrong')
    await userEvent.click(form.getByRole('button', { name: 'Send test email' }))
    await waitFor(() => expect(form.getByText('The server refused this password')).toBeVisible())
    expect(posts).toEqual([{ name: 'test-mail', body: { id: 7, host: 'smtp.example.com', password: 'wrong' } }])
    await userEvent.clear(form.getByRole('textbox', { name: 'Password' }))
    await userEvent.type(form.getByRole('textbox', { name: 'Password' }), 'right')
    await userEvent.click(form.getByRole('button', { name: 'Send test email' }))
    await waitFor(() => expect(within(document.body).getByText('Send test email: done')).toBeVisible())
    expect(within(document.body).getByRole('dialog', { name: 'Mail server' })).toBeVisible()
    await userEvent.click(form.getByRole('button', { name: 'Set mail server' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Mail server' })).toBeNull())
    expect(posts.at(-1)).toEqual({ name: 'set-mail', body: { id: 7, host: 'smtp.example.com', password: 'right' } })
  },
}
