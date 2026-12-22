import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { Page, Text, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: "Composed pages/Page in its address's organization", parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// An app's Upgrade link names its workspace: the plans page works in it as it opens, or says it is not one of the person's
const plans = page(
  'plans',
  Page({
    title: 'Plans',
    params: ['workspace'],
    organization: { param: 'workspace', notMember: 'This app’s workspace is not one of yours. Sign in as one of its members to choose its plan.' },
    children: Text({ children: 'Choose a plan' }),
  }),
)

const switched: string[] = []

// A person in two workspaces, working in the first; with `failing`, the first switch fails
const signedIn = (failing = false): AuthSession => {
  let fails = failing
  const base = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })
  let working = 'o1'
  const organizations = {
    ...base.organizations,
    list: async () => [{ id: 'o1', name: 'Lab', slug: 'lab' }, { id: 'o2', name: 'Acme', slug: 'acme' }],
    current: async () => ({ organization: { id: working, name: working, slug: working }, globalRoles: [] }),
    switchTo: async (id: string | null) => {
      if (fails) {
        fails = false
        throw new Error('The sign-in server did not answer')
      }
      switched.push(String(id))
      working = String(id)
      return { organizationId: id }
    },
  }
  return { ...base, organizations } as unknown as AuthSession
}

const Lab = ({ url, failing = false }: { url: string; failing?: boolean }) => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [plans.toModel()], rows: {} }))
  const [session] = useState(() => signedIn(failing))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={url} />
    </div>
  )
}

export const Switches: StoryObj = {
  name: 'Works in the workspace the address names (checks)',
  render: () => <Lab url="/plans?workspace=acme" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    switched.length = 0
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('Choose a plan')).toBeVisible())
    expect(switched).toEqual(['o2'])
  },
}

export const NotYours: StoryObj = {
  name: 'Says a workspace is not one of yours (checks)',
  render: () => <Lab url="/plans?workspace=other" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    switched.length = 0
    const canvas = within(canvasElement)
    expect(await canvas.findByText(/is not one of yours/)).toBeVisible()
    expect(canvas.queryByText('Choose a plan')).toBeNull()
    expect(switched).toEqual([])
  },
}

export const SwitchFails: StoryObj = {
  name: 'Says why it could not switch, and tries again (checks)',
  render: () => <Lab url="/plans?workspace=acme" failing />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    switched.length = 0
    const canvas = within(canvasElement)
    const alert = await canvas.findByRole('alert')
    expect(alert).toHaveTextContent('The organization of this page could not be opened.')
    expect(alert).toHaveTextContent('The sign-in server did not answer')
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(canvas.getByText('Choose a plan')).toBeVisible())
    expect(switched).toEqual(['o2'])
  },
}
