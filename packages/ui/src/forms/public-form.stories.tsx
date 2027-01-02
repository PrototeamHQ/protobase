import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type AuthSession, type ProblemError, type PublicForm } from '@protobase/client'
import { contact as contactTemplate, contactRequests, contactRequestsView } from '../../../../docs-examples/forms/contact'
import { defaultFormPage, FieldInput, formPage, Section, Show, Step, Steps, Trans, type LayoutNode } from '@protobase/layout'
import { formPath } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Public form', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

// Nobody signed in, and no anonymous role that reads: the rest of the app would ask to sign in.
const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })
const nobody: AuthSession = { ...signedIn, session: async () => undefined }

const view = contactRequestsView.toModel()
const { title, thanks, target } = contactTemplate.model
const formOf = (tree: LayoutNode, fields = target.fields!): PublicForm => ({ name: 'contact', access: 'public', title: title!, thanks, fields, resource: contactRequests.toModel(), view: { ...view, createPage: tree as never } })
const contact = formOf(defaultFormPage(target.fields!))

const refusal = (status: number, slug: string, detail: string, errors?: ProblemError[]) =>
  new ApiError({ type: `urn:protobase:problem:${slug}`, title: status === 429 ? 'Too Many Requests' : 'Bad Request', status, detail, ...(errors && { errors }) })

// The requests the story's form created, for its checks
const saved: Array<Record<string, unknown>> = []

const ContactForm = ({ form = contact, step, auth = nobody, openForm, submitForm }: { form?: PublicForm; step?: string; auth?: AuthSession; openForm?: () => Promise<PublicForm>; submitForm?: () => Promise<void> }) => {
  const [api] = useState(() => {
    saved.length = 0
    return fakeApi({ resources: [contactRequests.toModel()], views: [view], rows: { contact_requests: [] }, forms: [form], afterWrite: (_, row) => void saved.push(row), ...(submitForm && { submitForm }) })
  })
  return (
    <div className="h-screen">
      <App client={openForm ? { ...api.client, form: openForm } : api.client} auth={auth} initialUrl={formPath({ name: 'contact', ...(step !== undefined && { step }) })} />
    </div>
  )
}

const fill = async (canvasElement: HTMLElement, { email = 'ada@example.com' } = {}) => {
  const canvas = within(canvasElement)
  await userEvent.type(await canvas.findByRole('textbox', { name: 'Your name' }), 'Ada')
  await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), email)
  await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Topic' }), 'A repair')
  await userEvent.type(canvas.getByRole('textbox', { name: 'Message' }), 'My brakes squeak.')
  await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
  return canvas
}

export const Sending: StoryObj = { name: 'A contact form', render: () => <ContactForm /> }

export const SendingChecks: StoryObj = {
  ...Sending,
  name: 'A contact form (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Contact us' })).toBeVisible()
    expect(canvas.queryByRole('link', { name: 'Sign in' })).toBeNull()
    await fill(canvasElement)
    // The browser solves the bot check, then the form gives way to its thanks
    expect(await canvas.findByRole('status')).toHaveTextContent('Thanks, we will reply within a day.')
    expect(canvas.queryByRole('button', { name: 'Send' })).toBeNull()
    expect(saved).toEqual([expect.objectContaining({ name: 'Ada', email: 'ada@example.com', topic: 'repair', message: 'My brakes squeak.' })])
  },
}

const signInNeeded = async () => {
  throw refusal(401, 'unauthorized', 'Sign in')
}

export const SignInFirst: StoryObj = { name: 'A form for people who sign in', render: () => <ContactForm form={{ ...contact, access: 'signed_in' }} openForm={signInNeeded} /> }

export const SignInFirstChecks: StoryObj = {
  ...SignInFirst,
  name: 'A form for people who sign in (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Sign in to fill in this form' })).toBeVisible()
    // Signing in comes back to the form
    expect(canvas.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/-/sign-in?next=%2F-%2Fforms%2Fcontact')
  },
}

const noAccess = async () => {
  throw refusal(403, 'permission-denied', 'You may not create contact_requests')
}

export const NoAccess: StoryObj = { name: 'A form someone may not fill in', render: () => <ContactForm openForm={noAccess} /> }

export const NoAccessChecks: StoryObj = {
  ...NoAccess,
  name: 'A form someone may not fill in (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => expect(await within(canvasElement).findByText('You may not fill in this form.')).toBeVisible(),
}

// The page opens every form without a token first, which a form for people who sign in turns down
const onceSignedIn = () => {
  let asked = 0
  return () => (asked++ === 0 ? signInNeeded() : Promise.resolve({ ...contact, access: 'signed_in' as const }))
}

export const SignedInChecks: StoryObj = {
  name: 'A form filled in by someone signed in (checks)',
  tags: ['play', '!dev'],
  render: () => <ContactForm form={{ ...contact, access: 'signed_in' }} auth={signedIn} openForm={onceSignedIn()} />,
  play: async ({ canvasElement }) => {
    const canvas = await fill(canvasElement)
    expect(await canvas.findByRole('status')).toHaveTextContent('Thanks, we will reply within a day.')
    expect(saved).toEqual([expect.objectContaining({ name: 'Ada', topic: 'repair' })])
  },
}

// An API behind a token, as the app serves a form for people who sign in, in place of the browser's own fetch
const tokensSeen: string[] = []
const behindToken = () => {
  const real = window.fetch
  tokensSeen.length = 0
  window.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (!new URL(request.url).pathname.startsWith('/api/forms/')) return real(input, init)
    const token = request.headers.get('authorization') ?? 'none'
    tokensSeen.push(`${request.method} ${token}`)
    if (token !== 'Bearer story-token') return Response.json({ type: 'urn:protobase:problem:unauthorized', title: 'Unauthorized', status: 401, detail: 'Sign in' }, { status: 401, headers: { 'content-type': 'application/problem+json' } })
    return request.method === 'GET' ? Response.json({ ...contact, access: 'signed_in' }) : new Response(null, { status: 204 })
  }
  return () => { window.fetch = real }
}

export const SentWithTokenChecks: StoryObj = {
  name: 'A form read and sent with the token of who is signed in (checks)',
  tags: ['play', '!dev'],
  beforeEach: behindToken,
  render: () => <div className="h-screen"><App baseUrl="/api/v1" auth={signedIn} initialUrl={formPath({ name: 'contact' })} /></div>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Your name' }), 'Ada')
    // The first try, without a token, is not made again under what is filled in
    for (const event of ['visibilitychange', 'focus', 'offline', 'online']) window.dispatchEvent(new Event(event))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(canvas.getByRole('textbox', { name: 'Your name' })).toHaveValue('Ada')
    await fill(canvasElement)
    expect(await canvas.findByRole('status')).toHaveTextContent('Thanks, we will reply within a day.')
    expect(tokensSeen).toEqual(['GET none', 'GET Bearer story-token', 'POST Bearer story-token'])
  },
}

export const Refused: StoryObj = {
  name: 'A contact form the server refuses',
  render: () => <ContactForm submitForm={() => Promise.reject(refusal(400, 'invalid-record', 'email', [{ field: 'email', code: 'invalid-record', message: 'Enter an email address' }]))} />,
}

export const RefusedChecks: StoryObj = {
  ...Refused,
  name: 'A contact form the server refuses (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = await fill(canvasElement, { email: 'ada at example' })
    // The problem shows under its field, which takes focus; nothing else is said
    expect(await canvas.findByText('Enter an email address')).toBeVisible()
    const email = canvas.getByRole('textbox', { name: 'Email' })
    await waitFor(() => expect(email).toHaveFocus())
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(canvas.queryByRole('alert')).toBeNull()
    expect(canvas.getByRole('button', { name: 'Send' })).toBeEnabled()
  },
}

export const TooOften: StoryObj = {
  name: 'A contact form sent too often',
  render: () => <ContactForm submitForm={() => Promise.reject(refusal(429, 'too-many-submissions', 'This form was sent too often; wait a minute and send it again'))} />,
}

export const TooOftenChecks: StoryObj = {
  ...TooOften,
  name: 'A contact form sent too often (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = await fill(canvasElement)
    const banner = await canvas.findByRole('alert')
    expect(banner).toHaveTextContent('Not sent')
    expect(banner).toHaveTextContent('This form was sent too often; wait a minute and send it again')
    // What was typed stays, to send again
    expect(canvas.getByRole('textbox', { name: 'Message' })).toHaveValue('My brakes squeak.')
  },
}

export const OnAPhone: StoryObj = {
  name: 'A contact form on a phone',
  globals: { viewport: { value: 'mobile360' } },
  render: () => <ContactForm />,
}

export const OnAPhoneChecks: StoryObj = {
  ...OnAPhone,
  name: 'A contact form on a phone (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const message = await canvas.findByRole('textbox', { name: 'Message' })
    // Every field and the button fit the screen, which scrolls as a whole
    for (const control of [message, canvas.getByRole('textbox', { name: 'Your name' }), canvas.getByRole('button', { name: 'Send' })]) {
      expect(control.getBoundingClientRect().left).toBeGreaterThanOrEqual(0)
      expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await fill(canvasElement)
    expect(await canvas.findByRole('status')).toHaveTextContent('Thanks, we will reply within a day.')
  },
}

// A layout of the template's own: two fields beside each other, one asked only for a repair, in two steps
const laidOut = formOf(
  formPage(
    Steps({
      children: [
        Step({ name: 'you', label: 'You', children: Section({ title: 'How can we reach you?', children: [FieldInput({ source: 'name' }), FieldInput({ source: 'email' })] }) }),
        Step({ name: 'request', label: 'Your request', children: Section({ title: 'What is it about?', columns: 1, children: [FieldInput({ source: 'topic' }), Show({ when: '@form.topic = "repair"', children: FieldInput({ source: 'message', label: 'What is broken?', required: true }) })] }) }),
      ],
    }),
  ),
)

export const LaidOut: StoryObj = { name: 'A form with a layout of its own', render: () => <ContactForm form={laidOut} /> }

export const LaidOutOnAPhone: StoryObj = {
  ...LaidOut,
  name: 'A form with a layout of its own on a phone',
  tags: ['play', 'phone'],
  globals: { viewport: { value: 'mobile360' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Fields beside each other on a wide screen sit one under another here
    const [name, email] = [await canvas.findByRole('textbox', { name: 'Your name' }), canvas.getByRole('textbox', { name: 'Email' })]
    expect(email.getBoundingClientRect().top).toBeGreaterThan(name.getBoundingClientRect().bottom)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}

export const HiddenAnswerChecks: StoryObj = {
  ...LaidOut,
  name: 'A question hidden again sends no answer (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Your name' }), 'Ada')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), 'ada@example.com')
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Topic' }), 'A repair')
    await userEvent.type(await canvas.findByRole('textbox', { name: 'What is broken?' }), 'My brakes squeak.')
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Topic' }), 'An order')
    await waitFor(() => expect(canvas.queryByRole('textbox', { name: 'What is broken?' })).toBeNull())
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    await canvas.findByRole('status')
    expect(saved).toEqual([expect.objectContaining({ name: 'Ada', topic: 'order' })])
    expect(saved[0]!.message ?? null).toBeNull()
  },
}

export const OldStepLinkChecks: StoryObj = {
  name: 'A form without steps opened by an old link to one (checks)',
  tags: ['play', '!dev'],
  render: () => <ContactForm step="request" />,
  play: async ({ canvasElement }) => {
    const canvas = await fill(canvasElement)
    expect(await canvas.findByRole('status')).toHaveTextContent('Thanks, we will reply within a day.')
  },
}

export const EarlierStepRefusalChecks: StoryObj = {
  name: 'A form refused over a question on an earlier step (checks)',
  tags: ['play', '!dev'],
  render: () => <ContactForm form={laidOut} submitForm={() => Promise.reject(refusal(400, 'invalid-record', 'email', [{ field: 'email', code: 'invalid-record', message: 'This address takes no mail' }]))} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Your name' }), 'Ada')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), 'ada@example.test')
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Topic' }), 'An order')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    // Back on the step that asks it, with its problem under it and what was typed kept
    const problem = await canvas.findByText('This address takes no mail')
    await waitFor(() => expect(problem).toBeVisible())
    const email = canvas.getByRole('textbox', { name: 'Email' })
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveValue('ada@example.test')
    expect(canvas.queryByRole('alert')).toBeNull()
  },
}

export const RequiredWhileShownChecks: StoryObj = {
  ...LaidOut,
  name: 'A question required only while it shows, left empty (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Your name' }), 'Ada')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), 'ada@example.com')
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Topic' }), 'A repair')
    const message = await canvas.findByRole('textbox', { name: 'What is broken?' })
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(message).toHaveAttribute('aria-invalid', 'true'))
    expect(saved).toEqual([])
    await userEvent.type(message, 'My brakes squeak.')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toBeVisible()
    expect(saved).toEqual([expect.objectContaining({ topic: 'repair', message: 'My brakes squeak.' })])
  },
}

export const HiddenRefusalChecks: StoryObj = {
  name: 'A form refused over a question it hides (checks)',
  tags: ['play', '!dev'],
  render: () => <ContactForm form={laidOut} submitForm={() => Promise.reject(refusal(400, 'invalid-record', 'message', [{ field: 'message', code: 'required', message: 'Say what it is about' }]))} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Your name' }), 'Ada')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), 'ada@example.com')
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Topic' }), 'An order')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    const banner = await canvas.findByRole('alert')
    expect(banner).toHaveTextContent('Not sent')
    expect(banner).toHaveTextContent('Say what it is about')
    expect(canvas.getByRole('button', { name: 'Send' })).toBeEnabled()
  },
}

const translated: PublicForm = { ...formOf(formPage([Trans({ i18nKey: 'intro' }), FieldInput({ source: 'name' })]), ['name']), texts: { locale: 'nl', messages: { intro: 'Hoe heet u?' } } }

export const TranslatedChecks: StoryObj = {
  name: "A form in the visitor's language (checks)",
  tags: ['play', '!dev'],
  render: () => <ContactForm form={translated} />,
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText('Hoe heet u?')).toBeVisible()
  },
}

export const LaidOutChecks: StoryObj = {
  ...LaidOut,
  name: 'A form with a layout of its own (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Your name' }), 'Ada')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), 'ada@example.com')
    // Nothing is sent before the last step; each step has an address of its own, as a link
    expect(canvas.queryByRole('button', { name: 'Send' })).toBeNull()
    const next = canvas.getByRole('link', { name: 'Next' })
    expect(next).toHaveAttribute('href', '/-/forms/contact?step=request')
    await userEvent.click(next)
    expect(canvas.queryByRole('textbox', { name: 'What is broken?' })).toBeNull()
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Topic' }), 'A repair')
    await userEvent.type(await canvas.findByRole('textbox', { name: 'What is broken?' }), 'My brakes squeak.')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thanks, we will reply within a day.')
    expect(saved).toEqual([expect.objectContaining({ name: 'Ada', email: 'ada@example.com', topic: 'repair', message: 'My brakes squeak.' })])
  },
}
