import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type AuthSession } from '@protobase/client'
import { compileReadPlan, Reveal, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Record page/Step-up in the app’s words', parameters: { layout: 'fullscreen' } } satisfies Meta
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

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), secret_key: f.text().sensitive() })
  .primaryKey((r) => r.id)
const models = { apps: apps.toModel() }

const words = { authenticatorCode: 'Authenticator code', authenticatorRefused: 'That code did not work. Enter the current one.' }
const tree = Reveal({ field: 'secret_key', label: 'Show', masked: 'sb_secret_••••', hide: 'Hide', copy: { label: 'Copy', copied: 'Copied' }, stepUp: { title: "Confirm it's you: this is good for 15 minutes.", words, look: 'line' } }) as LayoutNode

const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .title((r) => r.name)
  .actions((a) => [a.flow('download', { label: 'Download archive', stepUp: { title: 'Confirm to download', words }, steps: [{ call: 'archive' }] })])
  .layout(() => [l.blocks(tree)])

const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'apps' }).plan } : item)
const withPlans = (model: ViewModel): ViewModel => ({ ...model, layout: model.layout.map(planned) })

const AppPage = () => {
  const [client] = useState(() => {
    const created = fakeApi({ resources: Object.values(models), views: [withPlans(appsView.toModel())], rows: { apps: [{ id: 2, name: 'shop' }] } }).client
    const reveal = async () => {
      if (!confirmed) throw strongSignInRequired()
      return 'sk_live_51H8'
    }
    const invoke = async () => {
      if (!confirmed) throw strongSignInRequired()
      return { ok: true }
    }
    return { ...created, invoke, reveal } as typeof created
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/apps/2" />
    </div>
  )
}

export const RevealWords: StoryObj = {
  name: "A reveal asks and shows in the app's words, and says a wrong code in its own (checks)",
  render: () => <AppPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    confirmed = false
    const canvas = within(canvasElement)
    // The app's masked text is read out, not hidden
    expect(await canvas.findByText('sb_secret_••••')).not.toHaveAttribute('aria-hidden')
    await userEvent.click(canvas.getByRole('button', { name: 'Show' }))
    // One plain line, no box of its own
    await canvas.findByText("Confirm it's you: this is good for 15 minutes.")
    expect(canvas.queryByRole('region', { name: "Confirm it's you: this is good for 15 minutes." })).toBeNull()
    const step = canvas.getByText("Confirm it's you: this is good for 15 minutes.").parentElement!
    await userEvent.type(within(step).getByLabelText('Authenticator code'), '000000')
    expect(await canvas.findByText('That code did not work. Enter the current one.')).toBeVisible()
    await userEvent.clear(within(step).getByLabelText('Authenticator code'))
    await userEvent.type(within(step).getByLabelText('Authenticator code'), '123456')
    expect(await canvas.findByText('sk_live_51H8')).toBeVisible()
    expect(canvas.getByRole('button', { name: 'Copy' })).toBeVisible()
    expect(canvas.getByRole('button', { name: 'Hide' })).toBeVisible()
  },
}

export const FlowWords: StoryObj = {
  name: "A flow's step-up asks in the app's words, its button giving way while it asks (checks)",
  render: () => <AppPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    confirmed = false
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Download archive' })
    await userEvent.click(button)
    const asking = within(await within(document.body).findByRole('dialog', { name: 'Download archive' }))
    expect(await asking.findByRole('region', { name: 'Confirm to download' })).toBeVisible()
    // While it asks, the button is not held and shows no spinner
    await waitFor(() => expect(button).toBeEnabled())
    expect(button.querySelector('.animate-spin')).toBeNull()
  },
}
