import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Card, FieldItems, Form, FunctionData, Input, RecordRepeater, Row, TextField, compileReadPlan } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../testing/objectives-domain'

// A record page's variables, listed from a function, with a NAME, value and Add variable under them that stays for the next
// one: each saved variable shows in the list at once, and the inputs are empty again.

const meta = { title: 'Page form/A form that stays for the next entry', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const tree = Card({
  title: 'Environment',
  children: [
    FunctionData({ name: 'env', function: 'objective-env', query: { objective: '{{@root.id}}' }, children: FieldItems({ source: 'variables', children: RecordRepeater({ children: Row({ className: 'gap-3', children: [TextField({ source: 'name' }), TextField({ source: 'value' })] }) }) }) }),
    Form({
      submit: 'Add variable',
      call: 'set-variable',
      again: true,
      body: { objective: '{{@root.id}}', name: '{{@form.name}}', value: '{{@form.value}}' },
      children: Row({ className: 'items-end gap-3', children: [Input({ name: 'name', label: 'NAME', required: true }), Input({ name: 'value', label: 'Value', required: true })] }),
    }),
  ],
})
const blocks = l.blocks(tree as unknown as BlockElementModel)
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

const Objective = () => {
  const [client] = useState(() => {
    const variables = [{ name: 'REGION', value: 'eu' }]
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'objective-env') return { variables: variables.map((entry) => ({ ...entry })) }
      const body = options?.body as { name: string; value: string }
      if (name === 'set-variable') variables.push({ name: body.name, value: body.value })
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
  name: 'Each saved entry shows at once, and the form is empty for the next (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('REGION')
    await userEvent.type(canvas.getByRole('textbox', { name: 'NAME' }), 'API_KEY')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Value' }), 'abc')
    await userEvent.click(canvas.getByRole('button', { name: 'Add variable' }))
    expect(await canvas.findByText('API_KEY')).toBeVisible()
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'NAME' })).toHaveValue(''))
    expect(canvas.getByRole('textbox', { name: 'Value' })).toHaveValue('')
    // The emptied form shows no problem with what it has not been given yet
    expect(canvas.getByRole('textbox', { name: 'NAME' })).not.toHaveAttribute('aria-invalid', 'true')
    await userEvent.type(canvas.getByRole('textbox', { name: 'NAME' }), 'DEBUG')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Value' }), '1')
    await userEvent.click(canvas.getByRole('button', { name: 'Add variable' }))
    expect(await canvas.findByText('DEBUG')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'On a phone', tags: ['play', 'phone'] }
