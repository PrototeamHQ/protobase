import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, ActionGroup, Card, compileReadPlan } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

const meta = { title: 'Record page/Actions as one part', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

// A pull request's Merge and Cancel answer in one line under both, and hold both once either answered; the device
// approvals hold each other while one runs, and say a refusal above them all
const tree = Card({
  title: 'Promotion',
  children: [
    ActionGroup({ hold: 'answered', children: [Action({ name: 'merge' }), Action({ name: 'cancel_promotion' })] }),
    ActionGroup({ line: 'top', children: [Action({ name: 'approve_laptop' }), Action({ name: 'approve_phone' })] }),
  ],
})
const blocks = l.blocks(tree as unknown as BlockElementModel, {
  actions: (a) => [
    a.flow('merge', { label: 'Merge and promote', steps: [{ call: 'merge', body: { objective: '{{id}}' } }] }),
    a.flow('cancel_promotion', { label: 'Cancel promotion', steps: [{ call: 'cancel', body: { objective: '{{id}}' } }] }),
    a.flow('approve_laptop', { label: 'Approve laptop', steps: [{ call: 'approve', body: { device: 'laptop' } }] }),
    a.flow('approve_phone', { label: 'Approve phone', steps: [{ call: 'approve', body: { device: 'phone' } }] }),
  ],
})
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

let release: () => void = () => {}

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async (name: string) => {
      if (name === 'approve') {
        await new Promise<void>((done) => (release = done))
        throw new Error('The device left the network')
      }
      return { ok: true }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/objectives/1" />
    </div>
  )
}

export const OneLine: StoryObj = {
  name: 'One line under both, holding both once answered (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Merge and promote' }))
    expect(await canvas.findByText('Merge and promote: done')).toBeVisible()
    expect(canvas.getByRole('button', { name: 'Merge and promote' })).toBeDisabled()
    expect(canvas.getByRole('button', { name: 'Cancel promotion' })).toBeDisabled()
    expect(within(document.body).queryByText('Merge and promote: done', { selector: '[data-toast] *' })).toBeNull()
  },
}

export const HoldWhileRunning: StoryObj = {
  name: 'One run holds the others, and its refusal reads above them (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Approve laptop' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Approve phone' })).toBeDisabled())
    release()
    const said = await canvas.findByText('The device left the network')
    // Above both buttons, which are free again
    expect(said.compareDocumentPosition(canvas.getByRole('button', { name: 'Approve laptop' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Approve phone' })).toBeEnabled())
  },
}
