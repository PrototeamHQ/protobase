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

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Record page/Block actions', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const tree = Card({
  title: 'Environment',
  children: [
    FunctionData({ name: 'env', function: 'objective-env', query: { objective: '{{@root.id}}' }, children: FieldItems({ source: 'variables', children: RecordRepeater({ children: Row({ className: 'items-center gap-3', children: [TextField({ source: 'name' }), Action({ name: 'remove_variable' })] }) }) }) }),
    Action({ name: 'restart' }),
    FunctionData({ name: 'promotion', function: 'objective-promotion', failed: 'Could not read what would be promoted', children: Text({ children: '{{summary}}' }) }),
    Action({ name: 'redeploy', failure: 'below', report: true }),
    Action({ name: 'cancel_plan', ask: 'popover', keep: 'Keep plan', variant: 'danger' }),
    Action({ name: 'add_samples', ran: 'Adding the sample data to {{title}}…' }),
    Action({ name: 'delete_objective', variant: 'danger' }),
  ],
})

// A delete that asks first, its dialog titled from the record its button sits on
const deleteDialog = dialog('delete_objective', Dialog({ title: 'Delete {{title}}?', children: [Text({ children: 'Type {{title}} to delete it.' }), Input({ name: 'typed', label: 'Title', required: true })] })).toModel()
const cancelDialog = dialog('cancel_plan', Dialog({ title: 'Cancel the plan of {{title}}?', description: 'It ends at the close of this period.' })).toModel()
const dialogs: DialogModel[] = [deleteDialog, cancelDialog].map((entry) => ({ ...entry, reads: compileReadPlan(entry.tree, { models: {}, item: true }).plan }))
const blocks = l.blocks(tree as unknown as BlockElementModel, {
  actions: (a) => [
    a.flow('remove_variable', { label: 'Remove', steps: [{ call: 'remove-variable', body: { objective: '{{@root.id}}', name: '{{name}}' } }] }),
    a.flow('restart', { label: 'Restart', steps: [{ call: 'restart', body: { objective: '{{id}}' } }] }),
    a.flow('cancel_plan', { label: 'Cancel plan', steps: [{ dialog: 'cancel_plan' }, { call: 'cancel-plan', body: { objective: '{{id}}' } }] }),
    a.flow('add_samples', { label: 'Add sample data', steps: [{ call: 'add-samples', body: { objective: '{{id}}' } }] }),
    a.flow('redeploy', { label: 'Redeploy', steps: [{ call: 'redeploy', body: { objective: '{{id}}' } }] }),
    a.flow('delete_objective', { label: 'Delete objective', steps: [{ dialog: 'delete_objective' }, { call: 'delete-objective', body: { objective: '{{id}}', typed: '{{@form.typed}}' } }] }),
  ],
})
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

// The objective's title once the sample data is added
const samplesTitle = 'Launch the beta, with samples'

/** What each call posted, by the call. */
const posts: Record<string, unknown> = {}

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows, dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'objective-env') return { variables: [{ name: 'API_KEY' }, { name: 'REGION' }] }
      if (name === 'objective-promotion') throw new Error('The staging branch is gone')
      posts[name] = options?.body
      if (name === 'redeploy') throw new Error('The build server did not answer')
      // Adding the samples renames the objective, which the line beside its button then reads
      if (name === 'add-samples') await base.update('objectives', 1, { title: samplesTitle }, '*')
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
    // The page's failed read says so too, in a banner of its own
    const said = (await canvas.findAllByRole('alert')).find((alert) => alert.textContent === 'The build server did not answer')!
    expect(said).toHaveTextContent('The build server did not answer')
    expect(redeploy.parentElement!.parentElement).toContainElement(said)
    expect(within(document.body).queryByText('Redeploy did not finish')).toBeNull()
  },
}

/** A block action that says itself it ran shows its own line beside its button, not the done toast, read from the record as the run left it. */
export const RanLine: StoryObj = {
  name: 'A block action says beside its button that it ran (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Add sample data' }))
    expect(await canvas.findByText(`Adding the sample data to ${samplesTitle}…`)).toHaveAttribute('role', 'status')
    // No toast says it is done as well
    await waitFor(() => expect(posts['add-samples']).toEqual({ objective: 1 }))
    expect(within(document.body).queryByText('Add sample data: done')).toBeNull()
  },
}

/** A block action that asks in a popover drops its question from its button, over the page, with its own Keep button. */
export const AsksInAPopover: StoryObj = {
  name: 'A block action asks in a popover from its button (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const title = String(objectiveRows.objectives![0]!.title)
    const button = await canvas.findByRole('button', { name: 'Cancel plan' })
    await userEvent.click(button)
    const asked = await canvas.findByRole('dialog', { name: `Cancel the plan of ${title}?` })
    // Dropped from the button, over the page, and no modal
    expect(button.closest('span.relative')).toContainElement(asked)
    expect(asked).not.toHaveAttribute('aria-modal')
    expect(within(asked).getByText('It ends at the close of this period.')).toBeVisible()
    await userEvent.click(within(asked).getByRole('button', { name: 'Keep plan' }))
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
    expect(posts['cancel-plan']).toBeUndefined()
    await userEvent.click(button)
    await userEvent.click(within(await canvas.findByRole('dialog')).getByRole('button', { name: 'Cancel plan' }))
    await waitFor(() => expect(posts['cancel-plan']).toEqual({ objective: 1 }))
  },
}

/** On a phone the same question rises as a sheet, with the same buttons. */
export const AsksOnAPhone: StoryObj = {
  name: 'A block action that asks in a popover, on a phone (checks)',
  render: () => <Objective />,
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', 'phone'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Cancel plan' }))
    const sheet = within(await within(document.body).findByRole('dialog'))
    expect(sheet.getByRole('button', { name: 'Keep plan' })).toBeVisible()
    expect(sheet.getByRole('button', { name: 'Cancel plan' })).toBeVisible()
  },
}

/** A read that fails says so in the app's own sentence, over what the server said. */
export const ReadFailed: StoryObj = {
  name: "A read that fails says so in the app's own words (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const said = (await canvas.findByText('Could not read what would be promoted')).closest('[role="alert"]')!
    expect(within(said as HTMLElement).getByText('The staging branch is gone')).toBeVisible()
    expect(canvas.queryByText('Could not load')).toBeNull()
  },
}
