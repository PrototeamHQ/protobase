import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, Page, Text, compileReadPlan, dialog, page, type DialogModel } from '@protobase/layout'
import { App } from '../../app'
import { ReloadPageProvider } from '../../dialogs/reload-page'
import { fakeApi } from '../../testing/fake-api'

// A plan's Cancel plan and Resume plan: once the call answers, the flow loads the page in full, as code of the page's
// own that keeps the plan must, in place of reading the page again. The story stands in for the browser's reload.

const meta = { title: 'Composed pages/A flow that ends by loading the page in full', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const plan = page(
  'plan',
  Page({ title: 'Plan', children: [Action({ name: 'resume_plan' }), Action({ name: 'cancel_plan' }), Action({ name: 'open_dashboard' })] }),
  {
    actions: (a) => [
      a.flow('resume_plan', { label: 'Resume plan', reload: true, steps: [{ call: 'resume-plan' }] }),
      a.flow('cancel_plan', { label: 'Cancel plan', reload: true, steps: [{ dialog: 'cancel_plan' }, { call: 'cancel-plan' }] }),
      // As staff's Open: the call works in another organization, then the dashboard loads in full for it
      a.flow('open_dashboard', { label: 'Open', steps: [{ call: 'enter', name: 'entered' }, { go: { kind: 'page', page: 'dashboard', params: { organization: '{{@data.entered.id}}' } }, reload: true }] }),
    ],
  },
).toModel()

const dashboard = page('dashboard', Page({ title: 'Dashboard', params: ['organization'], children: Text({ children: 'Organization {{@params.organization}}' }) })).toModel()

const asked = dialog('cancel_plan', Dialog({ title: 'Cancel plan', children: Text({ children: 'The plan ends at the close of this period.' }) })).toModel()
const dialogs: DialogModel[] = [{ ...asked, reads: compileReadPlan(asked.tree, { models: {} }).plan }]

/** What each call was sent and each reload, in order. */
const happened: string[] = []

const Console = () => {
  const [client] = useState(() => {
    happened.length = 0
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...plan, reads: compileReadPlan(plan.tree, { models: {} }).plan }, { ...dashboard, reads: compileReadPlan(dashboard.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string) => {
      happened.push(name)
      return name === 'enter' ? { id: 'o7' } : {}
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <ReloadPageProvider reload={() => happened.push('reload')} load={(path, replace) => happened.push(`load ${path}${replace ? ' in place' : ''}`)}>
        <App client={client} auth={session} initialUrl="/plan" />
      </ReloadPageProvider>
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'A flow loads the page in full once its last call answered (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(document.body)
    // With no dialog: the call, then the page loads, with no done notice
    await userEvent.click(await canvas.findByRole('button', { name: 'Resume plan' }))
    await waitFor(() => expect(happened).toEqual(['resume-plan', 'reload']))
    expect(body.queryByText(/Resume plan.*done/i)).toBeNull()

    // After a dialog: its button's call, then the page loads
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel plan' }))
    const asking = within(await body.findByRole('dialog', { name: 'Cancel plan' }))
    await userEvent.click(asking.getByRole('button', { name: 'Cancel plan' }))
    await waitFor(() => expect(happened).toEqual(['resume-plan', 'reload', 'cancel-plan', 'reload']))

    // A go step with reload loads its place in full, rather than opening it in the page
    await userEvent.click(canvas.getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(happened.slice(4)).toEqual(['enter', 'load /dashboard?organization=o7']))
    expect(canvas.getByRole('heading', { name: 'Plan' })).toBeVisible()
  },
}
