import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CardRow, Page, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Card row as a list without rules', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// The steps that unlock once other work is done, as one muted group of lines with no rule between them
const steps = resource('steps')
  .table('steps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), text: f.text(), rank: f.integer().sortable(), kind: f.enum(['step', 'waiting']).filterable() })
  .primaryKey((r) => r.id)

const today = page(
  'today',
  Page({
    title: 'Today',
    children: [
      CardRow({ title: 'Later', resource: 'steps', filter: "kind = 'step'", sort: ['rank'], layout: 'list', rules: false, children: Text({ className: 'text-sm text-muted-foreground', children: '{{text}}' }) }),
      // Rules between the steps, and none above the line of what waits
      CardRow({ title: 'Steps', resource: 'steps', sort: ['rank'], layout: 'list', rules: "kind != 'waiting'", children: Text({ children: '{{text}}' }) }),
    ],
  }),
)

const Today = () => {
  const [api] = useState(() => fakeApi({ resources: [steps.toModel()], views: [view<typeof steps>('steps').title((r) => r.text).toModel()], pages: [today.toModel()], rows: { steps: [{ id: 1, text: 'Review the import', rank: 1, kind: 'step' }, { id: 2, text: 'Ship the release', rank: 2, kind: 'step' }, { id: 3, text: '2 more wait on other work', rank: 3, kind: 'waiting' }] } }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/today" />
    </div>
  )
}

export const NoRule: StoryObj = { name: 'Lines parted by space alone', render: () => <Today /> }

export const NoRuleChecks: StoryObj = {
  ...NoRule,
  name: 'Lines parted by space alone (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = await canvas.findByRole('region', { name: 'Later' })
    const lines = await within(region).findAllByRole('listitem')
    expect(lines).toHaveLength(2)
    expect(getComputedStyle(lines[1]!).borderTopWidth).toBe('0px')
  },
}

export const RuledChecks: StoryObj = {
  ...NoRule,
  name: 'Rules where a condition says (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = await canvas.findByRole('region', { name: 'Steps' })
    const lines = await within(region).findAllByRole('listitem')
    expect(lines).toHaveLength(3)
    // None above the first, one above the second step, and none above what waits
    expect(lines.map((line) => line.querySelector('hr') !== null)).toEqual([false, true, false])
  },
}
