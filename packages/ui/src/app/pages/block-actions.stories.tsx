import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Card, FieldItems, FunctionData, RecordRepeater, Row, TextField, compileReadPlan } from '@protobase/layout'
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
  ],
})
const blocks = l.blocks(tree as unknown as BlockElementModel, {
  actions: (a) => [
    a.flow('remove_variable', { label: 'Remove', steps: [{ call: 'remove-variable', body: { objective: '{{@root.id}}', name: '{{name}}' } }] }),
    a.flow('restart', { label: 'Restart', steps: [{ call: 'restart', body: { objective: '{{id}}' } }] }),
  ],
})
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

/** What each call posted, by the call. */
const posts: Record<string, unknown> = {}

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'objective-env') return { variables: [{ name: 'API_KEY' }, { name: 'REGION' }] }
      posts[name] = options?.body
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
