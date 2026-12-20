import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Card, FieldItems, Form, FunctionData, Input, RecordRepeater, Row, TextField, compileReadPlan } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../testing/objectives-domain'

// NAME, a value of several lines and Save in one row under the variables: Ctrl or Cmd with Enter in the value saves, and
// the form stays for the next one with the new variable listed above it.

const meta = { title: 'Page form/A form in one row', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const tree = Card({
  title: 'Environment',
  children: [
    FunctionData({ name: 'env', function: 'objective-env', query: { objective: '{{@root.id}}' }, children: FieldItems({ source: 'variables', children: RecordRepeater({ children: Row({ className: 'gap-3', children: [TextField({ source: 'name' }), TextField({ source: 'value' })] }) }) }) }),
    Form({
      submit: 'Save',
      call: 'set-variable',
      again: true,
      row: true,
      body: { objective: '{{@root.id}}', name: '{{@form.name}}', value: '{{@form.value}}' },
      children: [Input({ name: 'name', label: 'NAME', required: true }), Input({ name: 'value', label: 'Value', type: 'multiline', required: true })],
    }),
  ],
})
const blocks = l.blocks(tree as unknown as BlockElementModel)
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

const saved: string[] = []

const Objective = () => {
  const [client] = useState(() => {
    saved.length = 0
    const variables = [{ name: 'REGION', value: 'eu' }]
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'objective-env') return { variables: variables.map((entry) => ({ ...entry })) }
      const body = options?.body as { name: string; value: string }
      saved.push(body.name)
      variables.push({ name: body.name, value: body.value })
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

const saves = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  await canvas.findByText('REGION')
  const value = canvas.getByRole('textbox', { name: 'Value' })
  expect(value).toHaveAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter')
  await userEvent.type(canvas.getByRole('textbox', { name: 'NAME' }), 'API_KEY')
  // Enter alone starts a line; Ctrl with Enter saves
  await userEvent.type(value, 'abc{Enter}def')
  expect(saved).toEqual([])
  await userEvent.keyboard('{Control>}{Enter}{/Control}')
  expect(await canvas.findByText('API_KEY')).toBeVisible()
  expect(saved).toEqual(['API_KEY'])
  await waitFor(() => expect(canvas.getByRole('textbox', { name: 'NAME' })).toHaveValue(''))
  expect(canvas.getByRole('textbox', { name: 'Value' })).toHaveValue('')
  return canvas
}

export const Checks: StoryObj = {
  name: 'NAME, value and Save in one row, saving on Ctrl+Enter (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = await saves(canvasElement)
    // One row: the button beside the value, level with its foot
    const name = canvas.getByRole('textbox', { name: 'NAME' }).getBoundingClientRect()
    const value = canvas.getByRole('textbox', { name: 'Value' }).getBoundingClientRect()
    const save = within(canvas.getByRole('textbox', { name: 'NAME' }).closest('form')!).getByRole('button', { name: 'Save' }).getBoundingClientRect()
    expect(value.left).toBeGreaterThan(name.right)
    expect(save.left).toBeGreaterThan(value.right)
    expect(Math.abs(save.bottom - value.bottom)).toBeLessThan(2)
  },
}

export const OnAPhone: StoryObj = {
  name: 'A form in one row stacks on a phone',
  render: () => <Objective />,
  globals: { viewport: { value: 'phone390' } },
  tags: ['play', 'phone'],
  play: async ({ canvasElement }) => {
    const canvas = await saves(canvasElement)
    const value = canvas.getByRole('textbox', { name: 'Value' }).getBoundingClientRect()
    expect(within(canvas.getByRole('textbox', { name: 'NAME' }).closest('form')!).getByRole('button', { name: 'Save' }).getBoundingClientRect().top).toBeGreaterThan(value.bottom)
  },
}
