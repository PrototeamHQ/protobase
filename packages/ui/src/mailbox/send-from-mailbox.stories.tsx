import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, AuthError, createStaticSession, type AuthSession } from '@protobase/client'
import { Dialog, Input, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import type { ActionModel, ViewModel } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'
import { salesResources, salesRows, salesViews } from '../app/pages/guide/sales-domain'

const gmail = { id: 'gmail', name: 'Gmail', provider: 'google', scopes: ['https://www.googleapis.com/auth/gmail.send'], params: { access_type: 'offline', prompt: 'consent' } }

// As the server's personal mail answers a send it could not make, a 409 problem with its code and provider.
const mailboxFailure = (slug: string, extras: Record<string, string>) => new ApiError({ type: `urn:protobase:problem:${slug}`, title: 'Conflict', status: 409, ...extras })
const notLinked = mailboxFailure('personal-mail-not-linked', { code: 'not_linked', detail: 'Link a mailbox to send mail from it' })
const expired = mailboxFailure('personal-mail-link-expired', { code: 'link_expired', provider: 'gmail', detail: 'The link to your mailbox has expired: link it again to send mail from it' })
const notConfigured = mailboxFailure('personal-mail-not-configured', { code: 'not_configured', detail: 'Sending from your own mailbox is not set up in this app' })
const refused = new ApiError({ type: 'urn:protobase:problem:send-failed', title: 'Cannot send', status: 502, detail: 'The mailbox did not take the message' })

// Refuses to start, so the story stays on the page instead of leaving for Google; it records where the link comes back to.
const linkPersonalMail = fn(async () => {
  throw new AuthError('Google is not set up.', 400, 'PROVIDER_NOT_FOUND')
})

/**
 * Signed in on an app that sends from people's own Gmail: `mail` the mailboxes linked with leave to send, `providers`
 * the sign-ins linked, and `links` the mailboxes the app offers, none with `personalMail: []`.
 */
const mailboxSession = (mail: string[], providers: string[], links = [gmail]): AuthSession => {
  const base = createStaticSession('story-token', { id: 'u-ana', email: 'ana@shop.example', name: 'Ana de Vries', role: 'admin' })
  return {
    ...base,
    status: async () => ({ ...(await base.status()), socialProviders: links.length > 0 ? ['google'] : [], personalMail: links }),
    account: { ...base.account, linkedPersonalMail: async () => mail, linkedProviders: async () => providers, linkPersonalMail },
  }
}

// Send asks for a note and sends from the person's mailbox; Resend asks again and sends, as Retry send does, from
// whichever mailbox the server picks, so it checks for none itself.
const models = Object.fromEntries(salesResources.map((model) => [model.name, model]))
const planned = (name: string, title: string, description?: string): DialogModel => {
  const tree = dialog(name, Dialog({ title, ...(description && { description }), children: [Input({ name: 'note', label: 'Note' })] })).toModel().tree
  return { name, resource: 'orders', tree, reads: compileReadPlan(tree, { models, root: 'orders' }).plan }
}
const dialogs = [planned('send_order', 'Send'), planned('resend_order', 'Resend', 'Send it again?')]
const send: ActionModel = { name: 'send', label: 'Send', icon: 'send', bulk: false, mailbox: true, run: { kind: 'flow', steps: [{ dialog: 'send_order' }, { call: 'send-order', body: { id: '{{id}}', note: '{{@form.note}}' } }] } }
const resend: ActionModel = { name: 'resend', label: 'Resend', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'resend_order' }, { call: 'resend-order', body: { id: '{{id}}', note: '{{@form.note}}' } }] } }
const views: ViewModel[] = salesViews.map((view) => (view.resource === 'orders' ? { ...view, actions: [...view.actions, send, resend] } : view))

const MailboxApp = ({ mail = [], providers = [], links, failure }: { mail?: string[]; providers?: string[]; links?: (typeof gmail)[]; failure?: unknown }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views, rows: salesRows, dialogs }).client
    // The API functions: Resend fails as the story says, Send goes out
    const invoke = async (name: string) => {
      if (name === 'resend-order' && failure) throw failure
      return { sent: true }
    }
    return { ...base, invoke } as typeof base
  })
  const [session] = useState(() => mailboxSession(mail, providers, links))
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/orders/1" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'Record page/Send from a mailbox', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const openDialog = async (canvasElement: HTMLElement, name: string) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name }))
  return within(await within(document.body).findByRole('dialog', { name }))
}

/** No mailbox linked: Send offers to connect Gmail instead of sending, and the sign-in comes back to this page, the record. */
export const NoMailbox: StoryObj = {
  tags: ['play'],
  render: () => <MailboxApp />,
  play: async ({ canvasElement }) => {
    linkPersonalMail.mockClear()
    const dialog = await openDialog(canvasElement, 'Send')
    expect(await dialog.findByRole('region', { name: 'Connect a mailbox to send' })).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Send' })).toBeDisabled()
    await userEvent.click(dialog.getByRole('button', { name: 'Connect Gmail' }))
    expect(linkPersonalMail).toHaveBeenCalledWith(expect.objectContaining({ id: 'gmail' }), window.location.href)
    expect(await dialog.findByText('Google is not set up.')).toBeVisible()
  },
}

/** Signed in with Google, which did not allow sending mail: that sign-in is named as no mailbox. */
export const GoogleSignInOnly: StoryObj = {
  tags: ['play'],
  render: () => <MailboxApp providers={['google']} />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement, 'Send')
    expect(await dialog.findByText('You sign in with Google, but that sign-in does not allow sending mail: connect Gmail to send from it.')).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Send' })).toBeDisabled()
  },
}

/** Gmail linked: Send asks nothing more and sends. */
export const MailboxLinked: StoryObj = {
  tags: ['play'],
  render: () => <MailboxApp mail={['gmail']} providers={['google']} />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement, 'Send')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled())
    expect(dialog.queryByRole('region', { name: 'Connect a mailbox to send' })).toBeNull()
    await userEvent.click(dialog.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Send' })).toBeNull())
  },
}

/** A send refused for want of a mailbox offers to connect one in place of the bare failure. */
export const FailedNotLinked: StoryObj = {
  tags: ['play'],
  render: () => <MailboxApp failure={notLinked} />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement, 'Resend')
    await userEvent.click(dialog.getByRole('button', { name: 'Resend' }))
    expect(await dialog.findByRole('button', { name: 'Connect Gmail' })).toBeVisible()
    expect(dialog.queryByText('Link a mailbox to send mail from it')).toBeNull()
  },
}

/** A send refused as the link expired offers to connect the mailbox again. */
export const FailedLinkExpired: StoryObj = {
  tags: ['play'],
  render: () => <MailboxApp mail={['gmail']} failure={expired} />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement, 'Resend')
    await userEvent.click(dialog.getByRole('button', { name: 'Resend' }))
    expect(await dialog.findByRole('region', { name: 'Connect your mailbox again' })).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Connect Gmail again' })).toBeEnabled()
  },
}

/** A send refused as the app has no mailbox to link says so in the reader's language, with nothing to connect. */
export const FailedNotConfigured: StoryObj = {
  tags: ['play'],
  render: () => <MailboxApp links={[]} failure={notConfigured} />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement, 'Resend')
    await userEvent.click(dialog.getByRole('button', { name: 'Resend' }))
    expect(await dialog.findByText("Sending from your own mailbox is not set up in this app, so no mailbox can be connected. Ask the app's administrator.")).toBeVisible()
    expect(dialog.queryByText('Sending from your own mailbox is not set up in this app')).toBeNull()
    expect(dialog.queryByRole('button', { name: /Connect Gmail/ })).toBeNull()
  },
}

/** A failure that is not about the mailbox shows as it is, with no offer to connect. */
export const FailedOtherwise: StoryObj = {
  tags: ['play'],
  render: () => <MailboxApp mail={['gmail']} failure={refused} />,
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement, 'Resend')
    await userEvent.click(dialog.getByRole('button', { name: 'Resend' }))
    expect(await dialog.findByText('The mailbox did not take the message')).toBeVisible()
    expect(dialog.queryByRole('button', { name: /Connect Gmail/ })).toBeNull()
  },
}
