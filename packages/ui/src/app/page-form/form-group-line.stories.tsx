import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, ActionGroup, Form, Input, Page, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/One refusal line for a form and its actions', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Environment variables: Save, Deploy and Discard under the pending changes, their refusals in one line at the foot
const env = page(
  'env',
  Page({
    title: 'Environment',
    children: ActionGroup({
      children: [
        Form({ submit: 'Save', call: 'save-variable', failure: 'group', children: Input({ name: 'name', label: 'Name' }) }),
        Action({ name: 'deploy' }),
        Action({ name: 'discard' }),
      ],
    }),
  }),
  {
    actions: (a) => [
      a.flow('deploy', { label: 'Deploy', steps: [{ call: 'deploy' }] }),
      a.flow('discard', { label: 'Discard', steps: [{ call: 'discard' }] }),
    ],
  },
).toModel()

const Env = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...env, reads: compileReadPlan(env.tree, { models: {} }).plan }] }).client
    const invoke = async (name: string) => {
      if (name === 'save-variable') throw new Error('A variable of that name exists')
      if (name === 'deploy') throw new Error('Nothing to deploy')
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/env" />
    </div>
  )
}

export const OneLine: StoryObj = {
  name: "Save's and Deploy's refusals in the part's one line (checks)",
  render: () => <Env />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'API_KEY')
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    const line = await canvas.findByRole('alert')
    expect(line).toHaveTextContent('A variable of that name exists')
    // Below every button of the part
    expect(canvas.getByRole('button', { name: 'Discard' }).compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(canvas.getByRole('button', { name: 'Deploy' }))
    await waitFor(() => expect(canvas.getByRole('alert')).toHaveTextContent('Nothing to deploy'))
    expect(canvas.getAllByRole('alert')).toHaveLength(1)
  },
}
