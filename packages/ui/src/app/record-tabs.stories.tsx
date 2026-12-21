import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Tab, Tabs, Text, compileReadPlan } from '@protobase/layout'
import type { BlockElementModel, LayoutItemModel } from '@protobase/schema'
import { App } from './app'
import { fakeApi } from './testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from './testing/objectives-domain'

const meta = { title: 'Record page/Tabs', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const layout: LayoutItemModel[] = [
  { kind: 'tab', title: 'Objective', items: [{ kind: 'section', title: 'Objective', fields: ['title'] }] },
  {
    kind: 'tab',
    title: 'Plan',
    items: [
      { kind: 'section', title: 'Planning', fields: ['quarter'] },
      { kind: 'related', title: 'Tasks', resource: 'tasks', field: 'id', through: { resource: 'objective_tasks', field: 'objective_id', key: 'task_id' }, columns: ['title', 'status'], sort: 'position', limit: 3 },
    ],
  },
]
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout, recordMode: 'read' as const } : view))

// On the browser's own history, which keeps the address the story starts at
const Objective = ({ search }: { search: string }) => {
  const [api] = useState(() => {
    window.history.replaceState(null, '', `/objectives/1${search}`)
    return fakeApi({ resources: objectiveResources, views, rows: objectiveRows })
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} />
    </div>
  )
}

export const Reading: StoryObj = { name: 'A record with tabs', render: () => <Objective search="" /> }

/** The first tab is open without a `tab` in the address; clicking another tab shows its items and puts its title in the address, which Edit keeps. */
export const ReadingChecks: StoryObj = {
  ...Reading,
  name: 'A record with tabs (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const first = await canvas.findByRole('tab', { name: 'Objective' })
    expect(first).toHaveAttribute('aria-current', 'page')
    expect(first.getAttribute('href')).not.toContain('tab=')
    await canvas.findByRole('heading', { name: 'Objective' })
    expect(canvas.queryByRole('heading', { name: 'Planning' })).toBeNull()

    await userEvent.click(canvas.getByRole('tab', { name: 'Plan' }))
    await canvas.findByRole('heading', { name: 'Planning' })
    await canvas.findByRole('heading', { name: 'Tasks' })
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('Plan')
    const edit = await canvas.findByRole('link', { name: 'Edit' })
    expect(edit.getAttribute('href')).toContain('edit=true')
    expect(edit.getAttribute('href')).toContain('tab=Plan')
  },
}

export const Editing: StoryObj = { name: 'A record with tabs, editing', render: () => <Objective search="?edit=true&tab=Plan" /> }

/** The form shows the same tabs; its fields on another tab keep their place, and the address keeps the form. */
export const EditingChecks: StoryObj = {
  ...Editing,
  name: 'A record with tabs, editing (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByRole('textbox', { name: 'Quarter' })
    expect(canvas.queryByRole('textbox', { name: 'Title' })).toBeNull()

    await userEvent.click(canvas.getByRole('tab', { name: 'Objective' }))
    await canvas.findByRole('textbox', { name: 'Title' })
    await waitFor(() => expect(new URLSearchParams(window.location.search).get('edit')).toBe('true'))
    expect(new URLSearchParams(window.location.search).has('tab')).toBe(false)
  },
}

// Tabs that show only while a condition on the record holds, at a parameter the view names, and tabs of a block tree in
// a parameter of their own
const partsTree = Tabs({ param: 'part', children: [Tab({ name: 'first', label: 'First part', children: Text({ children: 'What comes first' }) }), Tab({ name: 'second', label: 'Second part', children: Text({ children: 'What comes next' }) })] })
const named: LayoutItemModel[] = [
  { kind: 'tab', title: 'Objective', items: [{ kind: 'section', title: 'Objective', fields: ['title'] }] },
  { kind: 'tab', title: 'Plan', when: "quarter = '2026 Q4'", param: 'view', value: 'plan', gone: 'The {{value}} view is gone.', items: [{ kind: 'section', title: 'Planning', fields: ['quarter'] }] },
  { kind: 'tab', title: 'Parts', param: 'view', value: 'parts', items: [{ kind: 'blocks', tree: partsTree as unknown as BlockElementModel, reads: compileReadPlan(partsTree, { models: {}, root: 'objectives' }).plan }] },
]
const namedViews = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: named, recordMode: 'read' as const } : view))

const NamedTabs = ({ path }: { path: string }) => {
  const [api] = useState(() => {
    window.history.replaceState(null, '', path)
    return fakeApi({ resources: objectiveResources, views: namedViews, rows: objectiveRows })
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} />
    </div>
  )
}

/** A tab at the parameter the view names, which shows only while the record is planned for this quarter. */
export const NamedParameter: StoryObj = {
  name: 'Tabs at a parameter of their own, one while a condition holds (checks)',
  render: () => <NamedTabs path="/objectives/1" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const plan = await canvas.findByRole('tab', { name: 'Plan' })
    expect(plan.getAttribute('href')).toMatch(/\/objectives\/1\?view=plan$/)
    await userEvent.click(plan)
    await canvas.findByRole('heading', { name: 'Planning' })
    expect(new URLSearchParams(window.location.search).get('view')).toBe('plan')
    // The first tab opens at no parameter
    expect(canvas.getByRole('tab', { name: 'Objective' }).getAttribute('href')).toMatch(/\/objectives\/1$/)
  },
}

/** A record the condition does not hold for has no Plan tab. */
export const ConditionFails: StoryObj = {
  name: 'A tab whose condition fails is left out (checks)',
  render: () => <NamedTabs path="/objectives/3" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('tab', { name: 'Parts' })).toBeVisible()
    expect(canvas.queryByRole('tab', { name: 'Plan' })).toBeNull()
  },
}

const underlinedViews = namedViews.map((view) => (view.resource === 'objectives' ? { ...view, tabStrip: 'underline' as const } : view))

const UnderlinedTabs = () => {
  const [api] = useState(() => {
    window.history.replaceState(null, '', '/objectives/1')
    return fakeApi({ resources: objectiveResources, views: underlinedViews, rows: objectiveRows })
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} />
    </div>
  )
}

/** A view that draws its tabs underlined: words over a rule, the shown one underlined, each still a link. */
export const Underlined: StoryObj = {
  name: 'Tabs drawn underlined (checks)',
  render: () => <UnderlinedTabs />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const first = await canvas.findByRole('tab', { name: 'Objective' })
    expect(first).toHaveAttribute('aria-current', 'page')
    expect(first.className).toMatch(/border-b-2/)
    expect(first.className).toMatch(/border-foreground/)
    await userEvent.click(canvas.getByRole('tab', { name: 'Parts' }))
    await waitFor(() => expect(canvas.getByRole('tab', { name: 'Parts' })).toHaveAttribute('aria-selected', 'true'))
    // The rule sits right under the tabs, and the shown tab's panel is named by it
    expect(canvas.getByRole('tablist').parentElement!.className).not.toMatch(/py-/)
    expect(canvas.getByRole('tabpanel', { name: 'Parts' })).toBeVisible()
  },
}

/** The tabs are a tablist: only the shown one takes Tab, and the arrow keys, Home and End move to another and open it. */
export const ArrowKeys: StoryObj = {
  name: 'Tabs move with the arrow keys (checks)',
  render: () => <UnderlinedTabs />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const first = await canvas.findByRole('tab', { name: 'Objective', selected: true })
    expect(canvas.getByRole('tablist')).toBeVisible()
    expect(canvas.getByRole('tab', { name: 'Parts' })).toHaveAttribute('tabindex', '-1')
    first.focus()
    await userEvent.keyboard('{ArrowRight}')
    await waitFor(() => expect(canvas.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true'))
    expect(canvas.getByRole('tab', { name: 'Plan' })).toHaveFocus()
    expect(new URLSearchParams(window.location.search).get('view')).toBe('plan')
    await userEvent.keyboard('{End}')
    await waitFor(() => expect(canvas.getByRole('tab', { name: 'Parts' })).toHaveAttribute('aria-selected', 'true'))
    await userEvent.keyboard('{ArrowRight}')
    await waitFor(() => expect(canvas.getByRole('tab', { name: 'Objective' })).toHaveAttribute('aria-selected', 'true'))
    expect(canvas.getByRole('tab', { name: 'Objective' })).toHaveFocus()
  },
}

export const UnderlinedOnAPhone: StoryObj = { ...Underlined, name: 'Tabs drawn underlined on a phone', tags: ['play', 'phone'] }

/** An address naming a tab the record no longer has says so over the first tab, which it shows. */
export const TabGone: StoryObj = {
  name: 'A tab the address names that is gone says so (checks)',
  render: () => <NamedTabs path="/objectives/3?view=plan" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('The plan view is gone.')).toHaveAttribute('role', 'status')
    expect(canvas.getByRole('tab', { name: 'Objective' })).toHaveAttribute('aria-current', 'page')
    // A tab it has says nothing of the sort
    await userEvent.click(canvas.getByRole('tab', { name: 'Parts' }))
    await waitFor(() => expect(canvas.queryByText('The plan view is gone.')).toBeNull())
  },
}

/** A block tree's tabs keep theirs in the parameter they name, beside the record tab's. */
export const BlockTabs: StoryObj = {
  name: "A block tree's tabs in a parameter of the record's address (checks)",
  render: () => <NamedTabs path="/objectives/1?view=parts" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('What comes first')).toBeVisible()
    await userEvent.click(canvas.getByRole('link', { name: 'Second part' }))
    expect(await canvas.findByText('What comes next')).toBeVisible()
    const query = new URLSearchParams(window.location.search)
    expect([query.get('view'), query.get('part')]).toEqual(['parts', 'second'])
  },
}
