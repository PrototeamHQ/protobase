import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Answered, FileInput, Form, Input, Page, Text, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// New app: it opens the app's page once made, unless the plan's payment was declined, when it stays and says so as an
// alert, and its spreadsheet goes only to an app that is set up

const meta = { title: 'Page form/Going for one answer, staying for another', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const newApp = page(
  'new-app',
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create',
      call: 'create-app',
      go: { kind: 'page', page: 'app-home' },
      goWhen: '@data.answer.plan_ok = true',
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        FileInput({ name: 'sheet', function: 'preview-sheet', label: 'Spreadsheet', send: { function: 'app-spreadsheet', path: '/{{@data.answer.id}}', when: '@data.answer.plan_ok = true' }, children: Text({ children: '{{rows}} rows' }) }),
        Answered({ alert: true, children: Text({ children: '{{@form.name}} is created, but your card was declined, so it has no plan.' }) }),
      ],
    }),
  }),
)
const appHome = page('app-home', Page({ title: 'Your app', children: Text({ children: 'Its page.' }) }))

const calls: string[] = []
let planOk = false

const Console = () => {
  const [client] = useState(() => {
    calls.length = 0
    const base = fakeApi({ resources: [], pages: [newApp.toModel(), appHome.toModel()], rows: {} }).client
    const invoke = async (name: string, _options?: InvokeOptions) => {
      calls.push(name)
      if (name === 'preview-sheet') return { rows: 12 }
      if (name === 'create-app') return { id: 'a7', plan_ok: planOk }
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/new-app" />
    </div>
  )
}

const create = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'Shop')
  await userEvent.upload(canvas.getByLabelText('Spreadsheet'), new File(['a,b\n1,2\n'], 'shop.csv', { type: 'text/csv' }))
  expect(await canvas.findByText('12 rows')).toBeVisible()
  await userEvent.click(canvas.getByRole('button', { name: 'Create' }))
  return canvas
}

export const Declined: StoryObj = {
  name: 'A declined payment stays, says so as an alert, and sends no spreadsheet (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    planOk = false
    const canvas = await create(canvasElement)
    const alert = await canvas.findByRole('alert')
    expect(alert).toHaveTextContent('Shop is created, but your card was declined, so it has no plan.')
    expect(calls).not.toContain('app-spreadsheet')
  },
}

export const SetUp: StoryObj = {
  name: 'A set-up app sends its spreadsheet and opens its page (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    planOk = true
    const canvas = await create(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Your app' })).toBeVisible()
    await waitFor(() => expect(calls).toContain('app-spreadsheet'))
  },
}
