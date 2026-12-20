import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Card, Dialog, FieldItems, FunctionData, Input, RecordRepeater, Row, Text, TextField, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../testing/objectives-domain'

// A record page's block tree with actions of its own: one on the record, and one on each row of a function's answer,
// such as the variables of an app's environment. Neither shows on the record's rail.

const meta = { title: 'Record page/Block actions', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const tree = Card({
  title: 'Environment',
  children: [
    FunctionData({ name: 'env', function: 'objective-env', query: { objective: '{{@root.id}}' }, children: FieldItems({ source: 'variables', children: RecordRepeater({ children: Row({ className: 'items-center gap-3', children: [TextField({ source: 'name' }), Action({ name: 'remove_variable' })] }) }) }) }),
    Action({ name: 'restart' }),
    Action({ name: 'redeploy', failure: 'below', report: true }),
    Action({ name: 'add_samples', ran: 'Adding the sample data to {{title}}…' }),
    Action({ name: 'delete_objective', variant: 'danger' }),
  ],
})

// A delete that asks first, its dialog titled from the record its button sits on
const deleteDialog = dialog('delete_objective', Dialog({ title: 'Delete {{title}}?', children: [Text({ children: 'Type {{title}} to delete it.' }), Input({ name: 'typed', label: 'Title', required: true })] })).toModel()
const dialogs: DialogModel[] = [{ ...deleteDialog, reads: compileReadPlan(deleteDialog.tree, { models: {}, item: true }).plan }]
const blocks = l.blocks(tree as unknown as BlockElementModel, {
  actions: (a) => [
    a.flow('remove_variable', { label: 'Remove', steps: [{ call: 'remove-variable', body: { objective: '{{@root.id}}', name: '{{name}}' } }] }),
    a.flow('restart', { label: 'Restart', steps: [{ call: 'restart', body: { objective: '{{id}}' } }] }),
    a.flow('add_samples', { label: 'Add sample data', steps: [{ call: 'add-samples', body: { objective: '{{id}}' } }] }),
    a.flow('redeploy', { label: 'Redeploy', steps: [{ call: 'redeploy', body: { objective: '{{id}}' } }] }),
    a.flow('delete_objective', { label: 'Delete objective', steps: [{ dialog: 'delete_objective' }, { call: 'delete-objective', body: { objective: '{{id}}', typed: '{{@form.typed}}' } }] }),
  ],
})
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

/** What each call posted, by the call. */
const posts: Record<string, unknown> = {}

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows, dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'objective-env') return { variables: [{ name: 'API_KEY' }, { name: 'REGION' }] }
      posts[name] = options?.body
      if (name === 'redeploy') throw new Error('The build server did not answer')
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

export const Checks: StoryObj = {
  name: "A block tree's own actions run on a row and on the record, off the rail (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('REGION')
    const removes = await canvas.findAllByRole('button', { name: 'Remove' })
    expect(removes).toHaveLength(2)
    await userEvent.click(removes[1]!)
    await waitFor(() => expect(posts['remove-variable']).toEqual({ objective: 1, name: 'REGION' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Restart' }))
    await waitFor(() => expect(posts.restart).toEqual({ objective: 1 }))
    // Only the tree places them: the rail holds the record's own actions alone
    expect(canvas.getAllByRole('button', { name: 'Restart' })).toHaveLength(1)
  },
}

/** A block action's dialog reads the record its button sits on: its title and text name it. */
export const DialogOnTheRecord: StoryObj = {
  name: "A block action's dialog is titled from the record (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Delete objective' }))
    const title = String(objectiveRows.objectives![0]!.title)
    const asked = within(await within(document.body).findByRole('dialog', { name: `Delete ${title}?` }))
    expect(asked.getByText(`Type ${title} to delete it.`)).toBeVisible()
    await userEvent.type(asked.getByRole('textbox', { name: 'Title' }), title)
    await userEvent.click(asked.getByRole('button', { name: 'Delete objective' }))
    await waitFor(() => expect(posts['delete-objective']).toEqual({ objective: 1, typed: title }))
  },
}

/** A block action that shows its own failure says it under its button, not in a toast, and a new press clears it. */
export const FailureBelow: StoryObj = {
  name: "A block action's refusal shows under its button (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const redeploy = await canvas.findByRole('button', { name: 'Redeploy' })
    await userEvent.click(redeploy)
    const said = await canvas.findByRole('alert')
    expect(said).toHaveTextContent('The build server did not answer')
    expect(redeploy.parentElement!.parentElement).toContainElement(said)
    expect(within(document.body).queryByText('Redeploy did not finish')).toBeNull()
  },
}

/** A block action that says itself it ran shows its own line beside its button, not the done toast. */
export const RanLine: StoryObj = {
  name: 'A block action says beside its button that it ran (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Add sample data' }))
    const title = String(objectiveRows.objectives![0]!.title)
    expect(await canvas.findByText(`Adding the sample data to ${title}…`)).toHaveAttribute('role', 'status')
    // No toast says it is done as well
    await waitFor(() => expect(posts['add-samples']).toEqual({ objective: 1 }))
    expect(within(document.body).queryByText('Add sample data: done')).toBeNull()
  },
}
