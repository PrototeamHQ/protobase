import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type AuthSession, type InvokeOptions } from '@protobase/client'
import { compileReadPlan, Dialog, dialog, Reveal, Text, type DialogModel, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Record page/Reveal and step-up', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const base = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// An account with an authenticator app, whose code confirms it's them until the page reloads
let confirmed = false
const session: AuthSession = {
  ...base,
  verifyTwoFactor: async (input) => {
    confirmed = input.code === '123456'
    if (!confirmed) throw new Error('The code did not work')
    return base.verifyTwoFactor(input)
  },
  account: { ...base.account, signInMethods: async () => ({ ...(await base.account.signInMethods()), account: { password: true, passkeys: 0, twoFactor: true, authenticatorApp: true } }) },
}

const strongSignInRequired = () => new ApiError({ type: 'urn:protobase:problem:strong-sign-in-required', title: 'Forbidden', status: 403, detail: "Confirm it's you", minutes: 15 })

// A hosted app's keys: its secret key, a sensitive field, and its settings file, a computed reveal the server makes;
// rotating the keys logs the rotation, which any sign-in may, then calls a function that needs a recent strong sign-in

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), secret_key: f.text().sensitive() })
  .primaryKey((r) => r.id)
const models = { apps: apps.toModel() }

const blocks = [Reveal({ field: 'secret_key' }), Reveal({ reveal: 'env', label: 'Reveal the .env file' })]
// The server plans each block tree for its caller; the fake one serves the views as given, so the story plans them as the server would
const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'apps' }).plan } : item)
const withPlans = (model: ViewModel): ViewModel => ({ ...model, layout: model.layout.map(planned) })

const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .title((r) => r.name)
  .fields((r) => ({ secret_key: r.secret_key.label('Secret key') }))
  .actions((a) => [a.flow('rotate', { label: 'Rotate keys', steps: [{ dialog: 'rotate_keys' }, { call: 'log-rotation', body: { id: '{{id}}' } }, { call: 'rotate-keys', body: { id: '{{id}}' } }] })])
  .layout(() => blocks.map((block) => l.blocks(block)))

const rotateTree = dialog('rotate_keys', Dialog({ title: 'Rotate keys', children: Text({ children: 'The old keys stop working at once.' }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'rotate_keys', resource: 'apps', tree: rotateTree, reads: compileReadPlan(rotateTree, { models, root: 'apps' }).plan }]

/** What the page revealed and called, so a play can count it. */
const asked: string[] = []

const AppPage = () => {
  const [client] = useState(() => {
    const created = fakeApi({
      resources: Object.values(models),
      views: [withPlans(appsView.toModel())],
      rows: { apps: [{ id: 2, name: 'shop' }] },
      dialogs,
    }).client
    // As the server answers: the secret key is the record's, the settings file a computed reveal it makes
    const reveal = async (_resource: unknown, _key: unknown, field: string) => {
      asked.push(`reveal ${field}`)
      if (!confirmed) throw strongSignInRequired()
      return field === 'env' ? 'DATABASE_URL=postgres://shop' : 'sk_live_51H8'
    }
    const invoke = async (name: string, _options?: InvokeOptions) => {
      asked.push(`call ${name}`)
      if (name === 'rotate-keys' && !confirmed) throw strongSignInRequired()
      return { rotated: true }
    }
    return { ...created, invoke, reveal } as typeof created
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/apps/2" />
    </div>
  )
}

/** The keys as the page opens: each secret behind its button. */
export const Keys: StoryObj = { name: "An app's keys", render: () => <AppPage /> }

export const RevealChecks: StoryObj = {
  ...Keys,
  name: 'A secret shows once the person confirmed it is them, with Copy and Hide (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    confirmed = false
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Show Secret key' }))
    const step = await canvas.findByRole('region', { name: "Confirm it's you" })
    expect(canvasElement.textContent).not.toContain('sk_live_51H8')
    await userEvent.type(within(step).getByLabelText('Code from your authenticator app'), '123456')
    expect(await canvas.findByText('sk_live_51H8')).toBeVisible()
    // The shown secret is kept out of session recordings
    expect(canvas.getByText('sk_live_51H8').closest('[data-sensitive]')).not.toBeNull()
    expect(canvas.getByRole('button', { name: 'Copy the Secret key' })).toBeVisible()
    // Hide drops it; the next press asks the server again
    await userEvent.click(canvas.getByRole('button', { name: 'Hide Secret key' }))
    expect(canvas.queryByText('sk_live_51H8')).toBeNull()
    const before = asked.filter((entry) => entry === 'reveal secret_key').length
    await userEvent.click(canvas.getByRole('button', { name: 'Show Secret key' }))
    expect(await canvas.findByText('sk_live_51H8')).toBeVisible()
    expect(asked.filter((entry) => entry === 'reveal secret_key').length).toBe(before + 1)
  },
}

export const StepUpChecks: StoryObj = {
  ...Keys,
  name: 'A flow whose call needs a recent strong sign-in asks in its dialog, then calls again (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    confirmed = false
    asked.length = 0
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Rotate keys' }))
    const shown = within(await within(document.body).findByRole('dialog', { name: 'Rotate keys' }))
    await userEvent.click(shown.getByRole('button', { name: 'Rotate keys' }))
    const step = await shown.findByRole('region', { name: "Confirm it's you" })
    expect(within(step).getByText("This change needs you to confirm it's you in the last 15 minutes.")).toBeVisible()
    expect(shown.getByRole('button', { name: 'Rotate keys' })).toBeDisabled()
    await userEvent.type(within(step).getByLabelText('Code from your authenticator app'), '123456')
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Rotate keys' })).toBeNull())
    expect(asked.filter((entry) => entry === 'call rotate-keys')).toHaveLength(2)
    // The call before the refused one went through, so it runs once
    expect(asked.filter((entry) => entry === 'call log-rotation')).toHaveLength(1)
  },
}
