import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type AuthSession, type MetaShell } from '@protobase/client'
import { Action, Page, compileReadPlan, page } from '@protobase/layout'
import { App } from './app'
import { fakeApi } from './testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from './testing/objectives-domain'

// "Download archive" in the top bar calls a function that needs a recent strong sign-in, with no dialog before it: the
// person confirms it's them in a dialog of its own, and the call goes again.

const meta = { title: 'App shell/Step-up before a call', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const base = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// An account with an authenticator app, whose code confirms it's them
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

const shell: MetaShell = { actions: [{ name: 'download_archive', label: 'Download archive', bulk: false, run: { kind: 'flow', steps: [{ call: 'archive', name: 'archive' }, { go: '{{@data.archive.path}}' }] } }] }

/** Each call of the archive function, and whether it was let through. */
const calls: boolean[] = []

const Archive = () => {
  const [client] = useState(() => {
    confirmed = false
    calls.length = 0
    const created = fakeApi({ resources: objectiveResources, views: objectiveViews, rows: objectiveRows, shell }).client
    const invoke = async () => {
      calls.push(confirmed)
      if (!confirmed) throw new ApiError({ type: 'urn:protobase:problem:strong-sign-in-required', title: 'Forbidden', status: 403, detail: "Confirm it's you", minutes: 15 })
      return { path: '/objectives/2' }
    }
    return { ...created, invoke } as unknown as typeof created
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/objectives" />
    </div>
  )
}

export const Confirmed: StoryObj = {
  name: 'A call with no dialog before it asks to confirm, then goes again (checks)',
  render: () => <Archive />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Download archive' }))
    const prompt = within(await within(document.body).findByRole('dialog', { name: 'Download archive' }))
    await userEvent.type(prompt.getByLabelText('Code from your authenticator app'), '123456')
    await waitFor(() => expect(calls).toEqual([false, true]))
    await waitFor(() => expect(window.location.pathname.endsWith('/objectives/2') || canvas.queryByRole('heading', { name: 'Faster list pages' }) !== null).toBe(true))
    expect(within(document.body).queryByRole('dialog', { name: 'Download archive' })).toBeNull()
  },
}

export const Declined: StoryObj = {
  name: 'Closing the step-up ends the flow without saying it failed (checks)',
  render: () => <Archive />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Download archive' }))
    const prompt = within(await within(document.body).findByRole('dialog', { name: 'Download archive' }))
    await userEvent.click(prompt.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Download archive' })).toBeNull())
    expect(calls).toEqual([false])
    expect(within(document.body).queryByText(/Download archive failed/)).toBeNull()
  },
}

// The same call from a page's Action that asks in a popover: the step-up drops from its button, beside it, and the page
// stays as it was under it
const deletion = page('deletion', Page({ title: 'Deletion', children: Action({ name: 'download_archive', ask: 'popover' }) }), {
  actions: (a) => [a.flow('download_archive', { label: 'Download archive', steps: [{ call: 'archive', name: 'archive' }, { go: '{{@data.archive.path}}' }] })],
}).toModel()

const Beside = () => {
  const [client] = useState(() => {
    confirmed = false
    calls.length = 0
    const created = fakeApi({ resources: objectiveResources, views: objectiveViews, rows: objectiveRows, pages: [{ ...deletion, reads: compileReadPlan(deletion.tree, { models: {} }).plan }] }).client
    const invoke = async () => {
      calls.push(confirmed)
      if (!confirmed) throw new ApiError({ type: 'urn:protobase:problem:strong-sign-in-required', title: 'Forbidden', status: 403, detail: "Confirm it's you", minutes: 15 })
      return { path: '/objectives/2' }
    }
    return { ...created, invoke } as unknown as typeof created
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/deletion" />
    </div>
  )
}

export const BesideItsButton: StoryObj = {
  name: 'An Action that asks in a popover asks to confirm beside its button (checks)',
  render: () => <Beside />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Download archive' })
    await userEvent.click(button)
    const asking = await canvas.findByRole('dialog', { name: 'Download archive' })
    // Dropped from the span around its button, not over the page
    expect(button.parentElement!.contains(asking)).toBe(true)
    await userEvent.type(within(asking).getByLabelText('Code from your authenticator app'), '123456')
    await waitFor(() => expect(calls).toEqual([false, true]))
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: 'Download archive' })).toBeNull())
  },
}

export const BesideItsButtonOnAPhone: StoryObj = {
  name: 'An Action that asks in a popover asks to confirm in a dialog on a phone',
  render: () => <Beside />,
  globals: { viewport: { value: 'phone390' } },
  tags: ['play', 'phone'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Download archive' })
    await userEvent.click(button)
    const asking = await within(document.body).findByRole('dialog', { name: 'Download archive' })
    expect(button.parentElement!.contains(asking)).toBe(false)
  },
}
