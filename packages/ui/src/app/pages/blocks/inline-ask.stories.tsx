import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, Page, Text, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/An action that asks in its place', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Unlink: its question asks in the part, in place of its button, rather than in a dialog over the page
const repository = page('repository', Page({ title: 'Repository', children: Action({ name: 'unlink', ask: 'inline', variant: 'danger' }) }), {
  actions: (a) => [a.flow('unlink', { label: 'Unlink', steps: [{ dialog: 'unlink' }, { call: 'unlink-repository' }] })],
}).toModel()
const tree = dialog('unlink', Dialog({ title: 'Unlink?', children: Text({ children: 'The repository stays on GitHub.' }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'unlink', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

const calls: string[] = []

const Repository = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...repository, reads: compileReadPlan(repository.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string) => {
      calls.push(name)
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/repository" />
    </div>
  )
}

export const InPlace: StoryObj = {
  name: 'Asks in place of its button, and Cancel brings the button back (checks)',
  render: () => <Repository />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    calls.length = 0
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Unlink' }))
    const question = within(await canvas.findByRole('group', { name: 'Unlink?' }))
    expect(question.getByText('The repository stays on GitHub.')).toBeVisible()
    expect(within(document.body).queryByRole('dialog')).toBeNull()
    await userEvent.click(question.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Unlink' }))
    await userEvent.click(within(await canvas.findByRole('group', { name: 'Unlink?' })).getByRole('button', { name: 'Unlink' }))
    await waitFor(() => expect(calls).toEqual(['unlink-repository']))
  },
}
