import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, ChipField, Column, DateField, Field, Row, Show, Text } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Card tree', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@repairs.example', name: 'Pip', role: 'admin' })

const teams = resource('teams').table('teams').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id)
const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), state: f.enum(['open', 'done']).filterable(), due_on: f.date().optional(), team_id: f.relation('teams') })
  .primaryKey((r) => r.id)

// Each card is drawn from blocks: the title, its state as a chip, the team it is for, a due date while it is open, and
// a button that closes it
const card = Column({
  className: 'gap-1.5',
  children: [
    Row({ className: 'items-start justify-between gap-2', children: [Text({ className: 'font-medium', children: '{{title}}' }), ChipField({ source: 'state' })] }),
    Field({ source: 'team_id', label: false }),
    Show({ when: "state = 'open' AND NOT isNull(due_on)", children: Text({ className: 'text-xs text-muted-foreground', children: ['Due ', DateField({ source: 'due_on' })] }) }),
    Action({ name: 'close' }),
  ],
})

const ticketsView = (display: 'cards' | 'board') =>
  view<typeof tickets>('tickets')
    .title((r) => r.title)
    .list((r, d) => ({ columns: [r.title, r.state], displays: [d.cards({ title: r.title }, { card }), d.board({ by: r.state }, { card })], default: display }))
    .actions((a) => [a.update('close', { label: 'Close', when: "state = 'open'", set: { state: 'done' } })])

const Tickets = ({ display }: { display: 'cards' | 'board' }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [tickets.toModel(), teams.toModel()],
      views: [ticketsView(display).toModel(tickets.toModel()), view<typeof teams>('teams').title((r) => r.name).toModel(teams.toModel())],
      rows: {
        teams: [{ id: 1, name: 'Platform' }],
        tickets: [
          { id: 1, title: 'Broken lift', state: 'open', due_on: '2026-12-24', team_id: 1 },
          { id: 2, title: 'Squeaky door', state: 'done', due_on: null, team_id: 1 },
        ],
      },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/tickets" workspace="Repairs" />
    </div>
  )
}

export const CardTree: StoryObj = { name: 'Cards drawn from blocks', render: () => <Tickets display="cards" /> }

export const CardTreeChecks: StoryObj = {
  ...CardTree,
  name: 'Cards drawn from blocks (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Each card is one link to its record, named by its title, with the tree's blocks drawn in its record
    const link = await canvas.findByRole('link', { name: 'Broken lift' })
    expect(link.getAttribute('href')).toMatch(/\/tickets\/1$/)
    const lift = link.parentElement!
    expect(within(lift).getByText('Due', { exact: false })).toBeTruthy()
    // The relation is named as the list's read named it, and is a real link to its record
    expect(within(lift).getByRole('link', { name: 'Platform' }).getAttribute('href')).toMatch(/\/teams\/1$/)
    // The closed ticket shows no due date and no button
    const door = canvas.getByRole('link', { name: 'Squeaky door' }).parentElement!
    expect(within(door).queryByText('Due', { exact: false })).toBeNull()
    expect(within(door).queryByRole('button', { name: 'Close' })).toBeNull()
    // The card's own button runs the action on its record
    await userEvent.click(within(lift).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(within(lift).queryByRole('button', { name: 'Close' })).toBeNull())
  },
}

export const BoardTree: StoryObj = { name: 'Board cards drawn from blocks', render: () => <Tickets display="board" /> }

export const BoardTreeChecks: StoryObj = {
  ...BoardTree,
  name: 'Board cards drawn from blocks (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const lift = (await canvas.findByRole('link', { name: 'Broken lift' })).parentElement!
    expect(within(lift).getByRole('link', { name: 'Platform' })).toBeTruthy()
    expect(within(lift).getByRole('button', { name: 'Close' })).toBeTruthy()
  },
}
