import type { Meta, StoryObj } from '@storybook/react-vite'
import { userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Checklist, Dialog, Page, compileReadPlan, dialog, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const mobile390 = { name: 'Mobile 390', styles: { width: '390px', height: '844px' }, type: 'mobile' } as const
const meta = { title: 'Composed pages/Checklist', parameters: { layout: 'fullscreen', viewport: { options: { mobile390 } } } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })
const settings = page('settings', Page({ title: 'Settings', children: Action({ name: 'edit' }) }), {
  actions: (a) => [a.flow('edit', { label: 'Edit access', steps: [{ dialog: 'access' }, { call: 'save', body: { books: '{{@form.books}}' } }] })],
}).toModel()
const choices = [
  { id: 'research', name: 'Research notes' },
  { id: 'plans', name: 'Project plans' },
  { id: 'manage', name: 'Manage all notebooks', coversAll: true },
]

const access = (defaultValue: string[]): StoryObj => {
  const tree = dialog('access', Dialog({ title: 'Edit access', submit: [{ text: 'Save' }], children: Checklist({ name: 'books', label: 'Notebooks', choices, defaultValue }) })).toModel().tree
  const dialogs = [{ name: 'access', tree, reads: compileReadPlan(tree, { models: {} }).plan }]
  const pages = [{ ...settings, reads: compileReadPlan(settings.tree, { models: {} }).plan }]
  const { client } = fakeApi({ resources: [], rows: {}, pages, dialogs })
  client.invoke = async () => ({}) as never
  return {
    render: () => <div className="h-screen"><App client={client} auth={session} initialUrl="/settings" /></div>,
    play: async ({ canvasElement }) => {
      await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Edit access' }))
    },
  }
}

const globals = { viewport: { value: 'mobile390' } }
export const Individual = access(['research'])
export const IndividualMobile: StoryObj = { ...Individual, globals }
export const All = access(['research', 'plans', 'manage'])
export const AllMobile: StoryObj = { ...All, globals }
