import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, mocked, userEvent, waitFor, within } from 'storybook/test'
import { AuthError, createStaticSession, NetworkError, type AuthorizeDeviceClient, type AuthorizeStep, type AuthSession } from '@protobase/client'
import { authorizeRoute } from '@protobase/schema'
import { Router } from '../app/router'
import { AuthProvider } from '../auth/auth-provider'
import { AuthorizePage } from './authorize-page'
import { forgetAuthorizeSecret, keepAuthorizeSecret, noteCodeSent, takeAuthorizeSecret } from './authorize-secret'

type Args = Partial<AuthorizeDeviceClient> & { step?: AuthorizeStep; device?: string; seconds?: number; framed?: boolean; codeSent?: boolean; leaves?: boolean }

const roles = { roles: [{ name: 'editor', label: 'Editor' }, { name: 'reader', label: 'Reader' }], active: 'reader' }
const user = { id: 'u-sanne', email: 'sanne@veldhuis-supply.example', name: 'Sanne Veldhuis', role: 'editor' }

// The page as a link opened it: what the app asks is `step`, and each call answers as the story says.
const AuthorizeStory = ({ step = { step: 'prove', codes: ['totp', 'otp'], passkey: true }, device = 'Example Chat', seconds = 30 * 24 * 60 * 60, framed, codeSent, leaves, ...calls }: Args) => {
  const [left, setLeft] = useState(false)
  const [session] = useState((): AuthSession => {
    forgetAuthorizeSecret()
    keepAuthorizeSecret('st0ry')
    if (codeSent) noteCodeSent('st0ry')
    const base = createStaticSession('story-token', user)
    const status = async () => ({ ...(await base.status()), appName: 'Veldhuis Supply' })
    return { ...base, status, authorizeDevice: { ...base.authorizeDevice, open: async (secret) => ({ device, seconds, ...(secret === 'ticket' ? { step: 'role' as const, ...roles } : step) }), sendCode: async () => undefined, ...calls } }
  })
  return (
    <AuthProvider session={session}>
      <Router initialUrl={authorizeRoute}>
        {!left && <AuthorizePage isFramed={() => Boolean(framed)} />}
        {leaves && <button type="button" onClick={() => setLeft(true)}>Leave the page</button>}
      </Router>
    </AuthProvider>
  )
}

const meta = {
  title: 'Authorize a device',
  parameters: { layout: 'fullscreen' },
  decorators: [(Story) => <div className="h-screen"><Story /></div>],
  render: (args) => <AuthorizeStory {...args} />,
} satisfies Meta<Args>
export default meta

const authorizeOnceArmed = async (canvas: ReturnType<typeof within>) => {
  const button = await canvas.findByRole('button', { name: 'Authorize' })
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 2000 })
  await userEvent.click(button)
}

export const WithACode: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyCode: fn(async () => ({ authorized: true as const })) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Authorize Example Chat for the next 30\u00a0days' })).toBeVisible()
    expect(canvas.getByText('It can use Veldhuis Supply as you until then.')).toBeVisible()
    // It signs the device in, not this browser, so there is no browser to trust.
    expect(canvas.queryByRole('checkbox')).toBeNull()
    await userEvent.type(canvas.getByRole('textbox', { name: 'Code' }), '123456')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    expect(args.verifyCode).toHaveBeenCalledWith('st0ry', { method: 'totp', code: '123456' })
    expect(await canvas.findByRole('heading', { name: 'Example Chat is authorized' })).toBeVisible()
  },
}

export const WithAWrongCode: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyCode: async () => { throw new AuthError('Invalid code', 401, 'INVALID_CODE') } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Code' }), '000000')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    expect(await canvas.findByRole('alert')).toHaveTextContent('The code is not right.')
  },
}

export const WithACodeThenTheRole: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyCode: async () => ({ secret: 'ticket', ...roles }), chooseRole: fn(async () => ({ authorized: true as const })) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Code' }), '123456')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    // The one they last worked with is chosen.
    expect(await canvas.findByRole('radio', { name: 'Reader' })).toBeChecked()
    await userEvent.click(canvas.getByRole('radio', { name: 'Editor' }))
    await authorizeOnceArmed(canvas)
    expect(args.chooseRole).toHaveBeenCalledWith('ticket', 'editor')
    expect(await canvas.findByRole('heading', { name: 'Example Chat is authorized' })).toBeVisible()
  },
}

export const WithAnEmailedCode: StoryObj<Args> = {
  tags: ['play'],
  args: { step: { step: 'prove', codes: ['otp'], passkey: false }, sendCode: fn(async () => undefined) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    // Opening the link emails nobody.
    const send = await canvas.findByRole('button', { name: 'Email me a code' })
    expect(args.sendCode).not.toHaveBeenCalled()
    await userEvent.click(send)
    expect(await canvas.findByRole('textbox', { name: 'Code' })).toBeVisible()
    expect(args.sendCode).toHaveBeenCalledOnce()
    expect(args.sendCode).toHaveBeenCalledWith('st0ry')
  },
}

/** After a reload the page asks for the code it emailed before, as a link emails only a few. */
export const WithACodeEmailedBefore: StoryObj<Args> = {
  tags: ['play'],
  args: { codeSent: true, step: { step: 'prove', codes: ['otp'], passkey: false }, sendCode: fn(async () => undefined) },
  play: async ({ canvasElement, args }) => {
    expect(await within(canvasElement).findByRole('textbox', { name: 'Code' })).toBeVisible()
    expect(args.sendCode).not.toHaveBeenCalled()
  },
}

const offline = async () => { throw new NetworkError({ cause: undefined }) }

export const WithoutAConnection: StoryObj<Args> = {
  tags: ['play'],
  args: { open: fn(offline) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('alert')).toHaveTextContent('Could not reach the server. Try again.')
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(args.open).toHaveBeenCalledTimes(2))
  },
}

export const WithTheConnectionLost: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyCode: offline },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Code' }), '123456')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    expect(await canvas.findByRole('alert')).toHaveTextContent('Could not reach the server. Try again.')
  },
}

const authorizedLate = () => new Promise<{ authorized: true }>((resolve) => { setTimeout(() => resolve({ authorized: true }), 400) })

/** An answer about the link before does not end the one that was opened since. */
export const AnotherLinkOpened: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyCode: fn(authorizedLate) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Code' }), '123456')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    window.location.hash = 'an0ther'
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Code' })).toHaveValue(''))
    await new Promise((resolve) => { setTimeout(resolve, 600) })
    expect(canvas.queryByRole('heading', { name: 'Example Chat is authorized' })).toBeNull()
    await userEvent.type(canvas.getByRole('textbox', { name: 'Code' }), '654321')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    expect(args.verifyCode).toHaveBeenLastCalledWith('an0ther', { method: 'totp', code: '654321' })
  },
}

/** Asking for an email while the code is checked waits for it, and does not undo that it went through. */
export const EmailAskedWhileTheCodeIsChecked: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyCode: authorizedLate, sendCode: fn(async () => { throw new AuthError('Ended', 410, 'AUTHORIZE_LINK_ENDED') }) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Code' }), '123456')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Email me a code instead' }))
    expect(await canvas.findByRole('heading', { name: 'Example Chat is authorized' })).toBeVisible()
    expect(args.sendCode).not.toHaveBeenCalled()
  },
}

/** An answer that comes once the page is gone leaves the link opened since alone. */
export const AnotherLinkKeptAfterLeaving: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyCode: authorizedLate, leaves: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Code' }), '123456')
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Leave the page' }))
    keepAuthorizeSecret('an0ther')
    await new Promise((resolve) => { setTimeout(resolve, 600) })
    expect(takeAuthorizeSecret()).toBe('an0ther')
  },
}

/** Nor does a late answer to trying the link before again. */
export const AnotherLinkOpenedWhileTryingAgain: StoryObj<Args> = {
  tags: ['play'],
  args: { open: fn() },
  beforeEach: ({ args }) => {
    mocked(args.open!)
      .mockReset()
      .mockImplementationOnce(offline)
      .mockImplementationOnce(() => new Promise((_, reject) => { setTimeout(() => reject(new AuthError('Ended', 410, 'AUTHORIZE_LINK_ENDED')), 400) }))
      .mockResolvedValue({ device: 'Example Chat', seconds: 60 * 60, step: 'prove', codes: ['totp'], passkey: false })
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(args.open).toHaveBeenCalledTimes(2))
    window.location.hash = 'an0ther'
    await canvas.findByRole('textbox', { name: 'Code' })
    await new Promise((resolve) => { setTimeout(resolve, 600) })
    expect(canvas.getByRole('textbox', { name: 'Code' })).toBeVisible()
    // A reload still opens the newer link.
    expect(takeAuthorizeSecret()).toBe('an0ther')
  },
}

export const WithAPasskey: StoryObj<Args> = {
  tags: ['play'],
  args: { step: { step: 'prove', codes: [], passkey: true }, verifyPasskey: fn(async () => ({ authorized: true as const })) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Authorize' }))
    expect(args.verifyPasskey).toHaveBeenCalledWith('st0ry', undefined)
    expect(await canvas.findByRole('heading', { name: 'Example Chat is authorized' })).toBeVisible()
  },
}

export const WithSomeoneElsesPasskey: StoryObj<Args> = {
  tags: ['play'],
  args: { verifyPasskey: async () => { throw new AuthError('Other person', 403, 'AUTHORIZE_OTHER_PERSON') } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Use a passkey' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Authorize' }))
    expect(await canvas.findByRole('alert')).toHaveTextContent('This passkey is not of the account the link is for.')
    await userEvent.click(canvas.getByRole('button', { name: 'Use a code instead' }))
    expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const WithTheRole: StoryObj<Args> = {
  tags: ['play'],
  args: { step: { step: 'role', ...roles }, seconds: 8 * 60 * 60, chooseRole: fn(async () => ({ authorized: true as const })) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Authorize Example Chat for the next 8\u00a0hours' })).toBeVisible()
    await authorizeOnceArmed(canvas)
    expect(args.chooseRole).toHaveBeenCalledWith('st0ry', 'reader')
  },
}

export const SignInFirst: StoryObj<Args> = {
  tags: ['play'],
  args: { step: { step: 'sign-in', other: false } },
  play: async ({ canvasElement }) => {
    const link = await within(canvasElement).findByRole('link', { name: 'Sign in' })
    expect(link).toHaveAttribute('href', '/-/sign-in?next=%2F-%2Fauthorize')
  },
}

export const SignedInAsSomeoneElse: StoryObj<Args> = { args: { step: { step: 'sign-in', other: true } } }

export const SetUpFirst: StoryObj<Args> = { args: { step: { step: 'set-up' } } }

export const LinkEnded: StoryObj<Args> = {
  tags: ['play'],
  args: { open: async () => { throw new AuthError('Ended', 410, 'AUTHORIZE_LINK_ENDED') } },
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  },
}

/** Another site's frame could have someone press Authorize unseen, so the page calls nothing there. */
export const InsideAnotherSite: StoryObj<Args> = {
  tags: ['play'],
  args: { framed: true, open: fn() },
  play: async ({ canvasElement, args }) => {
    expect(await within(canvasElement).findByRole('link', { name: 'Open it on its own' })).toBeVisible()
    expect(args.open).not.toHaveBeenCalled()
  },
}
