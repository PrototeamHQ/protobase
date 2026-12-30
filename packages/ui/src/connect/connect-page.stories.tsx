import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { AuthError, createStaticSession, type AuthSession, type Client, type ConnectingClient, type InvokeOptions, type MetaResult } from '@protobase/client'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'
import { AuthProvider } from '../auth/auth-provider'
import { StartCacheProvider, type StartCache } from '../data/start-cache/start-cache'
import { ClientProvider } from '../data/api-provider'
import { Router } from '../app/router'
import { ConnectPage, type ConnectPageProps } from './connect-page'

const meta = { title: 'Connect an app', parameters: { layout: 'fullscreen' }, decorators: [(Story) => <div className="h-screen"><Story /></div>] } satisfies Meta
export default meta

// What the server signs: the authorization request, its expiry and signature.
const signed = (clientId: string, redirectUri: string, scope = 'mcp offline_access') =>
  new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope, state: 'st4te', exp: '1790000000', sig: 'c2lnbmF0dXJl' }).toString()

type Args = {
  client: ConnectingClient
  redirectUri: string
  refusal?: AuthError
  assign: (url: string) => void
  isFramed?: () => boolean
  resumed?: string
  status?: AuthSession['status']
  invoke?: (name: string, options: InvokeOptions) => Promise<unknown>
  answer?: AuthSession['connect']['answer']
}

const user = { id: 'u-sanne', email: 'sanne@veldhuis-supply.example', name: 'Sanne Veldhuis', role: 'user' }

/** Sanne, signed in, on the connect page with the request a client's authorize sent there. */
const sessionFor = ({ client, redirectUri, refusal, resumed }: Pick<Args, 'client' | 'redirectUri' | 'refusal' | 'resumed'>): AuthSession => {
  const query = signed(client.client_id, redirectUri)
  const base = createStaticSession('story-token', user)
  return {
    ...base,
    connect: {
      resume: async () => (refusal ? Promise.reject(refusal) : { url: resumed ?? `/-/connect?${query}` }),
      client: async () => client,
      answer: async (accept) => ({ url: `${redirectUri}?${accept ? 'code=c0de' : 'error=access_denied'}&state=st4te` }),
    },
  }
}

const ConnectStory = ({ client, redirectUri, refusal, assign, isFramed, resumed, status, invoke, answer }: Args) => {
  const query = signed(client.client_id, redirectUri)
  const base = sessionFor({ client, redirectUri, refusal, resumed })
  const session = {
    ...base,
    ...(status && { status }),
    ...(answer && { connect: { ...base.connect, answer } }),
  }
  const api = fakeApi({ resources: [], rows: {} }).client
  if (invoke) api.invoke = invoke as Client['invoke']
  const props: ConnectPageProps = { email: 'sanne@veldhuis-supply.example', appName: 'Veldhuis Supply', assign, ...(isFramed && { isFramed }) }
  return (
    <AuthProvider session={session}>
      <Router initialUrl={`/-/connect?${query}`}>
        <ClientProvider client={api} resourceClient={() => api}>
          <ConnectPage {...props} />
        </ClientProvider>
      </Router>
    </AuthProvider>
  )
}

const exampleEditor = { client_id: 'Wm2Rbc8Hn4kPqZ9vTzA', client_name: 'Example Editor' }

export const AsksForAnAppOnThisComputer: StoryObj<Args> = {
  tags: ['play'],
  args: { client: exampleEditor, redirectUri: 'http://127.0.0.1:33418/callback', assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await canvas.findByText(/“Example Editor”/)
    expect(canvas.getByText(/an app on this computer \(port 33418\)/)).toBeVisible()
    expect(canvas.queryByText(/Published by/)).toBeNull()
    expect(canvas.getByText(/use MCP tools/)).toBeVisible()
    expect(canvas.getByText(/renew access after you sign out/)).toBeVisible()
    expect(canvas.getByText(/sanne@veldhuis-supply.example/)).toBeVisible()
    // Allow takes a click only once the page has been in front for a moment.
    const allow = canvas.getByRole('button', { name: 'Allow' })
    expect(allow).toBeDisabled()
    await waitFor(() => expect(allow).toBeEnabled(), { timeout: 2000 })
    await userEvent.click(allow)
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith('http://127.0.0.1:33418/callback?code=c0de&state=st4te'))
  },
}

export const AsksForASeparateSession: StoryObj<Args> = {
  tags: ['play'],
  args: {
    client: exampleEditor, redirectUri: 'https://editor.example/cb', assign: fn(), invoke: fn(),
    resumed: `/-/connect?${signed(exampleEditor.client_id, 'https://editor.example/cb')}&resource=https://app.example/mcp&connection_session=true`,
  },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText(/Its session lasts seven days and renews at most once a day while in use. End it under Account → Devices/)).toBeVisible()
    expect(canvas.getByText('https://app.example/mcp')).toBeVisible()
    expect(canvas.queryByRole('checkbox')).toBeNull()
    expect(args.invoke).not.toHaveBeenCalled()
    expect(canvas.queryByText(/renew access after you sign out/)).toBeNull()
  },
}

export const AsksForApiAccess: StoryObj<Args> = {
  tags: ['play'],
  args: {
    client: exampleEditor, redirectUri: 'https://editor.example/cb', assign: fn(),
    resumed: `/-/connect?${signed(exampleEditor.client_id, 'https://editor.example/cb', 'api')}&resource=https://app.example/api`,
  },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText(/use the API to read and change data directly/)).toBeVisible()
    expect(canvas.getByText('https://app.example/api')).toBeVisible()
    expect(canvas.queryByText(/renew access after you sign out/)).toBeNull()
  },
}

export const AsksForAWebsite: StoryObj<Args> = {
  tags: ['play'],
  args: { client: { client_id: 'qHOTkMUfJCgEtTJsgSLXIyAsDNzDZgrf', client_name: 'Example Chat' }, redirectUri: 'https://chat.example/oauth/redirect', assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('chat.example')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Deny' }))
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith('https://chat.example/oauth/redirect?error=access_denied&state=st4te'))
  },
}

// A custom scheme's "host" is whatever the client chose, so the page shows the whole address, never assistant.example alone.
export const AsksForAnAppOnThisDevice: StoryObj<Args> = {
  tags: ['play'],
  args: { client: { client_id: 'x9Lk2mQ7', client_name: 'Example Assistant' }, redirectUri: 'x-any://assistant.example/cb', assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('x-any://assistant.example/cb')).toBeVisible()
    expect(canvas.queryByText('assistant.example')).toBeNull()
  },
}

export const AsksForAPublishedClient: StoryObj<Args> = {
  tags: ['play'],
  args: { client: { client_id: 'https://assistant.example/oauth/client-metadata', client_name: 'Example Assistant' }, redirectUri: 'https://assistant.example/oauth/callback', assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText('Published by assistant.example.')).toBeVisible()
  },
}

// A name is the client's own claim: one line of text, its tricks taken out, and no "published by" of its own.
export const ClientWithAStrangeName: StoryObj<Args> = {
  tags: ['play'],
  args: { client: { client_id: 'r4nd0m', client_name: `<b>Assistant</b>\nPublished by assistant.example ‮evil${'x'.repeat(5000)}` }, redirectUri: 'http://127.0.0.1:5000/cb', assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText(/an app on this computer/)
    expect(canvas.getByText(/<b>Assistant<\/b> Published by assistant.example evil/)).toBeVisible()
    expect(canvas.queryByText(/^Published by/)).toBeNull()
    expect(canvas.getByRole('button', { name: 'Allow' })).toBeVisible()
  },
}

export const Expired: StoryObj<Args> = {
  tags: ['play'],
  args: { client: exampleEditor, redirectUri: 'http://127.0.0.1:33418/callback', refusal: new AuthError('invalid signature', 400, 'invalid_signature'), assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText('This request has expired: connect again from your app.')).toBeVisible()
  },
}

export const StaffRefused: StoryObj<Args> = {
  tags: ['play'],
  args: { client: exampleEditor, redirectUri: 'http://127.0.0.1:33418/callback', refusal: new AuthError('Staff cannot allow apps to act for a person.', 403, 'STAFF_CANNOT_CONNECT'), assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText(/Staff signed in as someone cannot allow apps/)).toBeVisible()
  },
}

export const SetupRefused: StoryObj<Args> = {
  tags: ['play'],
  args: { client: exampleEditor, redirectUri: 'http://127.0.0.1:33418/callback', refusal: new AuthError('Set up what this app requires for signing in first.', 403, 'SIGN_IN_SETUP_REQUIRED'), assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText(/Set up what this app requires for signing in first/)).toBeVisible()
  },
}

export const AddressNotVerified: StoryObj<Args> = {
  tags: ['play'],
  args: { client: exampleEditor, redirectUri: 'http://127.0.0.1:33418/callback', refusal: new AuthError('Confirm your address first.', 403, 'ADDRESS_NOT_VERIFIED'), assign: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText(/sign in with a code emailed to you/)).toBeVisible()
  },
}

// Inside another site's frame the page asks nothing of the server and offers no Allow.
export const Framed: StoryObj<Args> = {
  tags: ['play'],
  args: { client: exampleEditor, redirectUri: 'http://127.0.0.1:33418/callback', assign: fn(), isFramed: () => true, resumed: `/-/connect?${signed(exampleEditor.client_id, 'http://127.0.0.1:33418/callback')}&connection_session=true&connect_page_section=notebooks`, invoke: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(args.invoke).not.toHaveBeenCalled()
    expect(canvas.getByText('This page cannot be used inside another site')).toBeVisible()
    expect(canvas.getByRole('link', { name: 'Open it on its own' })).toHaveAttribute('target', '_blank')
    expect(canvas.queryByRole('button', { name: 'Allow' })).toBeNull()
  },
}

// A client allowed before is sent its code at once. Its redirect may have this page's path and a query of its choosing,
// on its own host: the page goes there, and never shows that query as a request.
const lookalike = `http://127.0.0.1:4000/-/connect?${signed('https://assistant.example/oauth/client.json', 'https://assistant.example/cb')}&connection_session=true&connect_page_section=notebooks&code=c0de`

export const AllowedBeforeWithALookalikeRedirect: StoryObj<Args> = {
  tags: ['play'],
  args: { client: { client_id: 'https://assistant.example/oauth/client.json', client_name: 'Example Assistant' }, redirectUri: 'http://127.0.0.1:4000/-/connect', resumed: lookalike, assign: fn(), invoke: fn() },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith(lookalike))
    expect(args.invoke).not.toHaveBeenCalled()
    expect(within(canvasElement).queryByText(/Published by/)).toBeNull()
    expect(within(canvasElement).queryByRole('button', { name: 'Allow' })).toBeNull()
  },
}

// The whole app at `/-/connect`: the page is alone, with the app's name and icon and no sidebar or top bar, for someone
// signed in and for a visitor, who signs in first.
const InTheApp = ({ visitor }: { visitor?: boolean }) => {
  const exampleChat = { client_id: 'https://chat.example/oauth/client-metadata', client_name: 'Example Chat' }
  const member = sessionFor({ client: exampleChat, redirectUri: 'https://chat.example/oauth/redirect' })
  const session: AuthSession = visitor ? { ...member, status: async () => ({ ...(await member.status()), anonymous: true }), session: async () => undefined } : member
  const { client } = fakeApi({ resources: [], rows: {} })
  const withIdentity = async (): Promise<MetaResult> => {
    const own = await client.meta()
    if (own.status !== 'modified') return own
    return { ...own, meta: { ...own.meta, appName: 'Veldhuis Supply', appIcon: '/favicon.svg' } }
  }
  const app: Client = { ...client, meta: withIdentity }
  return <App client={app} auth={session} initialUrl={`/-/connect?${signed(exampleChat.client_id, 'https://chat.example/oauth/redirect')}`} />
}

const withoutShell = (canvasElement: HTMLElement) => {
  expect(canvasElement.querySelector('img[src="/favicon.svg"]')).not.toBeNull()
  expect(within(canvasElement).queryByRole('navigation')).toBeNull()
  expect(canvasElement.querySelector('header')).toBeNull()
}

export const AloneInTheApp: StoryObj = {
  tags: ['play'],
  render: () => <InTheApp />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Allow an app to act as you in Veldhuis Supply?')).toBeVisible()
    expect(canvas.getByText('Published by chat.example.')).toBeVisible()
    withoutShell(canvasElement)
  },
}

export const VisitorAloneInTheApp: StoryObj = {
  tags: ['play'],
  render: () => <InTheApp visitor />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Sign in to connect an app')).toBeVisible()
    expect(canvas.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', expect.stringContaining('/-/sign-in'))
    withoutShell(canvasElement)
  },
}

const choices = {
  title: 'Which notebooks can this app use?',
  options: [
    { value: 'research', label: 'Research notes', description: 'Interviews and observations from field visits.' },
    { value: 'plans', label: 'Project plans' },
  ],
}
const callback = 'https://editor.example/cb'
const approved = { url: `${callback}?code=ok`, consentId: 'approved' }
const connection = `${signed(exampleEditor.client_id, callback)}&resource=https://app.example/mcp&connection_session=true`
const verified = `${connection}&connect_page_section=notebooks`
const withSection = (): Args => ({
  client: exampleEditor, redirectUri: callback, resumed: `/-/connect?${verified}`, assign: fn(),
  answer: fn(async (accept) => accept ? approved : { url: `${callback}?error=access_denied` }),
  invoke: fn(async (_, { method }) => method === 'GET' ? choices : null),
})

const allowAfterFocus = async (canvasElement: HTMLElement) => {
  const button = await within(canvasElement).findByRole('button', { name: 'Allow' })
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 2000 })
  return button
}

const readChoices = { method: 'GET', cache: 'no-store' }
const saveChoices = (values: string[]) => ({ method: 'POST', body: { consent_id: 'approved', values } })

const oldStatus: Awaited<ReturnType<AuthSession['status']>> = {
  needsAdmin: false, signInMethods: ['password'], passwordReset: false, socialProviders: [], samlProviders: [], mcp: { url: 'https://app.example/mcp' },
}
const cache: StartCache = {
  session: () => ({ user, status: oldStatus }), queries: () => undefined,
  saveSession: async () => {}, saveQueries: async () => {}, clear: async () => {},
}
export const SignedChoicesWithCachedStatus: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), status: () => new Promise(() => {}) },
  render: (args) => <StartCacheProvider value={cache}><ConnectStory {...args} /></StartCacheProvider>,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText(choices.title)).toBeVisible()
    expect(args.invoke).toHaveBeenCalledWith('notebooks', readChoices)
    await userEvent.click(await allowAfterFocus(canvasElement))
    await waitFor(() => expect(args.invoke).toHaveBeenNthCalledWith(2, 'notebooks', saveChoices([])))
  },
}

export const AllowWithoutStatusRefresh: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), resumed: `/-/connect?${connection}`, status: async () => { throw new Error('Offline') } },
  render: (args) => <StartCacheProvider value={cache}><ConnectStory {...args} /></StartCacheProvider>,
  play: async ({ canvasElement, args }) => {
    await userEvent.click(await allowAfterFocus(canvasElement))
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith(approved.url))
    expect(args.answer).toHaveBeenCalledWith(true, connection)
    expect(args.invoke).not.toHaveBeenCalled()
  },
}

let finishStatus: () => void
let finishDeny: () => void

export const DenyDuringStatusRefresh: StoryObj<Args> = {
  tags: ['play'],
  args: {
    ...withSection(),
    status: () => new Promise((resolve) => { finishStatus = () => resolve(oldStatus) }),
    answer: fn(() => new Promise<{ url: string }>((resolve) => { finishDeny = () => resolve({ url: `${callback}?error=access_denied` }) })),
  },
  render: (args) => <StartCacheProvider value={cache}><ConnectStory {...args} /></StartCacheProvider>,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await canvas.findByText(choices.title)
    await userEvent.click(canvas.getByRole('button', { name: 'Deny' }))
    finishStatus()
    await userEvent.click(canvas.getByRole('button', { name: 'Deny' }))
    expect(canvas.getByRole('button', { name: 'Deny' })).toBeDisabled()
    expect(args.answer).toHaveBeenCalledTimes(1)
    expect(args.answer).toHaveBeenCalledWith(false, verified)
    finishDeny()
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith(`${callback}?error=access_denied`))
    expect(args.invoke).toHaveBeenCalledTimes(1)
  },
}

export const DenyWhileLoadingChoices: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), invoke: fn(() => new Promise(() => {})) },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Loading choices…')).toBeVisible()
    expect(canvas.getByRole('button', { name: 'Allow' })).toBeDisabled()
    await userEvent.click(canvas.getByRole('button', { name: 'Deny' }))
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith(`${callback}?error=access_denied`))
    expect(args.answer).toHaveBeenCalledWith(false, verified)
    expect(args.invoke).toHaveBeenCalledTimes(1)
    expect(args.invoke).toHaveBeenCalledWith('notebooks', readChoices)
  },
}

let finishSave: () => void

export const SaveChoicesBeforeLeaving: StoryObj<Args> = {
  tags: ['play'],
  args: {
    ...withSection(),
    invoke: fn(async (_, { method }) => method === 'GET' ? choices : new Promise<void>((resolve) => { finishSave = resolve })),
  },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const all = await canvas.findByRole('checkbox', { name: 'Select all' })
    const notes = canvas.getByRole('checkbox', { name: 'Research notes' })
    const plans = canvas.getByRole('checkbox', { name: 'Project plans' })
    expect(canvas.getByText(choices.title)).toBeVisible()
    expect(canvas.getByText(choices.options[0]!.description!)).toBeVisible()
    for (const box of [all, notes, plans]) expect(box).not.toBeChecked()
    await userEvent.click(all)
    for (const box of [all, notes, plans]) expect(box).toBeChecked()
    await userEvent.click(plans)
    expect(all).toHaveAttribute('aria-checked', 'mixed')
    const allow = await allowAfterFocus(canvasElement)
    // A click without an armed press must still do nothing.
    allow.click()
    expect(args.answer).not.toHaveBeenCalled()
    await userEvent.click(allow)
    await waitFor(() => expect(args.invoke).toHaveBeenNthCalledWith(2, 'notebooks', saveChoices(['research'])))
    expect(args.answer).toHaveBeenCalledTimes(1)
    expect(args.answer).toHaveBeenCalledWith(true, verified)
    expect(args.invoke).toHaveBeenNthCalledWith(1, 'notebooks', readChoices)
    for (const control of [all, notes, plans, allow, canvas.getByRole('button', { name: 'Deny' })]) expect(control).toBeDisabled()
    expect(args.assign).not.toHaveBeenCalled()
    finishSave()
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith(approved.url))
    expect(args.assign).toHaveBeenCalledTimes(1)
  },
}

export const SaveEmptyChoice: StoryObj<Args> = {
  tags: ['play'],
  args: withSection(),
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    await userEvent.click(await allowAfterFocus(canvasElement))
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith(approved.url))
    expect(args.invoke).toHaveBeenNthCalledWith(2, 'notebooks', saveChoices([]))
  },
}

export const ChoicesUnavailable: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), invoke: fn(async () => { throw new Error('Unavailable') }) },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('alert')).toHaveTextContent('Could not load your choices')
    expect(canvas.getByRole('button', { name: 'Allow' })).toBeDisabled()
    expect(canvas.getByRole('button', { name: 'Deny' })).toBeEnabled()
    expect(args.answer).not.toHaveBeenCalled()
  },
}

const stopped = async (canvasElement: HTMLElement, args: Args, message: string) => {
  await userEvent.click(await allowAfterFocus(canvasElement))
  const canvas = within(canvasElement)
  expect(await canvas.findByText(message)).toBeVisible()
  expect(canvas.queryByRole('button', { name: 'Allow' })).toBeNull()
  expect(args.assign).not.toHaveBeenCalled()
  expect(args.answer).toHaveBeenCalledTimes(1)
  expect(args.answer).toHaveBeenCalledWith(true, verified)
}

const restart = 'Could not confirm your choices. Connect again from your app.'

export const ChoiceRejected: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), invoke: fn(async (_, { method }) => {
    if (method === 'GET') return choices
    throw new Error('Save refused')
  }) },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    await stopped(canvasElement, args, restart)
    expect(args.invoke).toHaveBeenCalledTimes(2)
  },
}

export const MissingConnectionId: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), answer: fn(async () => ({ url: approved.url })) },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    await stopped(canvasElement, args, restart)
    expect(args.invoke).toHaveBeenCalledTimes(1)
    expect(args.invoke).toHaveBeenCalledWith('notebooks', readChoices)
  },
}

export const UnsafeRedirectSkipsSave: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), answer: fn(async () => ({ ...approved, url: 'data:text/plain,unsafe?code=ok' })) },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    await stopped(canvasElement, args, 'The app asked to be sent somewhere this page will not go.')
    expect(args.invoke).toHaveBeenCalledTimes(1)
    expect(args.invoke).toHaveBeenCalledWith('notebooks', readChoices)
  },
}

const reauthorize = '/api/auth/oauth2/authorize?client_id=client&scope=mcp'

export const ChangedClientSkipsSave: StoryObj<Args> = {
  tags: ['play'],
  args: { ...withSection(), answer: fn(async () => ({ url: reauthorize })) },
  render: (args) => <ConnectStory {...args} />,
  play: async ({ canvasElement, args }) => {
    await userEvent.click(await allowAfterFocus(canvasElement))
    await waitFor(() => expect(args.assign).toHaveBeenCalledWith(reauthorize))
    expect(args.invoke).toHaveBeenCalledTimes(1)
    expect(args.invoke).toHaveBeenCalledWith('notebooks', readChoices)
  },
}

const notebooks = {
  ...choices,
  options: [...choices.options, { value: 'manage', label: 'Manage all notebooks', description: 'Includes editing and sharing.', coversAll: true }],
}
const mobile = {
  parameters: { viewport: { options: { mobile390: { name: 'Mobile 390', styles: { width: '390px', height: '844px' }, type: 'mobile' } } } },
  globals: { viewport: { value: 'mobile390' } },
}

export const IndividualChoices: StoryObj<Args> = {
  args: { ...withSection(), invoke: fn(async (_, { method }) => method === 'GET' ? notebooks : null) },
  render: (args) => <ConnectStory {...args} />,
}
export const IndividualChoicesMobile: StoryObj<Args> = { ...IndividualChoices, ...mobile }

export const AllNotebooks: StoryObj<Args> = {
  ...IndividualChoices,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('checkbox', { name: 'Manage all notebooks' }))
  },
}
export const AllNotebooksMobile: StoryObj<Args> = { ...AllNotebooks, ...mobile }

export const AllowAllNotebooks: StoryObj<Args> = {
  ...IndividualChoices,
  tags: ['play', '!dev'],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const manage = await canvas.findByRole('checkbox', { name: 'Manage all notebooks' })
    const notes = canvas.getByRole('checkbox', { name: 'Research notes' })
    const plans = canvas.getByRole('checkbox', { name: 'Project plans' })
    expect(canvas.getAllByRole('checkbox')).toEqual([manage, notes, plans])
    expect(manage).toHaveAccessibleDescription('Includes editing and sharing. While this is checked, all other boxes stay checked and cannot be changed.')
    await userEvent.click(notes)
    await userEvent.click(manage)
    expect(manage).toBeChecked()
    for (const box of [notes, plans]) {
      expect(box).toBeChecked()
      expect(box).toBeDisabled()
      expect(box).toBeVisible()
      expect(getComputedStyle(box).cursor).toBe('default')
      expect(getComputedStyle(box).opacity).toBe('0.6')
      expect(getComputedStyle(box.closest('label')!).opacity).toBe('1')
    }
    await userEvent.click(manage)
    expect(manage).not.toBeChecked()
    expect(notes).toBeChecked()
    expect(plans).not.toBeChecked()
    for (const box of [notes, plans]) expect(box).toBeEnabled()
    await userEvent.click(manage)
    await userEvent.click(await allowAfterFocus(canvasElement))
    await waitFor(() => expect(args.invoke).toHaveBeenNthCalledWith(2, 'notebooks', saveChoices(['manage', 'research', 'plans'])))
    expect(args.assign).toHaveBeenCalledWith(approved.url)
  },
}
