import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Answered, FileInput, Form, Input, Page, Select, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// A New app form that starts from a spreadsheet: it reads the file for a preview, again for another sheet picked, and
// posts it to the app once the create call answered with the app's id

const meta = { title: 'Page form/A file it keeps', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const newApp = page(
  'new-app',
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create',
      call: 'create-app',
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        FileInput({
          name: 'preview',
          function: 'preview-sheet',
          label: 'Spreadsheet',
          required: true,
          query: { sheet: '{{@form.sheet}}' },
          send: { function: 'app-spreadsheet', path: '/{{@data.answer.id}}', query: { sheet: '{{@form.sheet}}' } },
          children: [Select({ name: 'sheet', label: 'Sheet', choices: '{{sheets}}' }), Text({ children: '{{rows}} rows in {{sheet}}' })],
        }),
        Answered({ title: 'Your app is ready', children: Text({ children: 'App {{id}} holds the spreadsheet.' }) }),
      ],
    }),
  }),
)

// The same form whose file not going ends it in the app's words, with a link to the app made
const endingApp = page(
  'new-app-ending',
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create',
      call: 'create-app',
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        FileInput({
          name: 'preview',
          function: 'preview-sheet',
          label: 'Spreadsheet',
          required: true,
          send: { function: 'app-spreadsheet', path: '/{{@data.answer.id}}', failed: { text: '{{@form.name}} is created, but its spreadsheet was not imported', link: 'Open its page', to: { kind: 'page', page: 'new-app', params: { app: '{{@data.answer.id}}' } } } },
          children: Text({ children: '{{rows}} rows in {{sheet}}' }),
        }),
      ],
    }),
  }),
)

/** Each call made, in order, with the name of the file it carried. */
const calls: Array<{ name: string; path?: string; query?: Record<string, string>; file?: string; body?: unknown }> = []

const Console = ({ failsOnce = false, url = '/new-app' }: { failsOnce?: boolean; url?: string }) => {
  const [client] = useState(() => {
    calls.length = 0
    let failed = !failsOnce
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [newApp.toModel(), endingApp.toModel()], rows: { notes: [] } }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      calls.push({ name, ...(options?.path && { path: options.path }), ...(options?.query && { query: options.query }), ...(options?.raw instanceof File && { file: options.raw.name }), ...(options?.body !== undefined && { body: options.body }) })
      if (name === 'preview-sheet') {
        const sheet = options?.query?.sheet || 'Orders'
        return { sheets: ['Orders', 'Customers'], sheet, rows: sheet === 'Orders' ? 12 : 30 }
      }
      if (name === 'create-app') return { id: 'a7' }
      if (name === 'app-spreadsheet' && !failed) {
        failed = true
        throw new Error('The upload was cut off')
      }
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={url} />
    </div>
  )
}

const sheetFile = () => new File(['a,b\n1,2\n'], 'shop.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })

// Names the app, picks the file and its second sheet, as each story starts
const fillIn = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'Shop')
  expect(canvas.getByRole('button', { name: 'Create' })).toBeDisabled()
  await userEvent.upload(canvas.getByLabelText('Spreadsheet'), sheetFile())
  expect(await canvas.findByText('12 rows in Orders')).toBeVisible()
  await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Sheet' }), 'Customers')
  expect(await canvas.findByText('30 rows in Customers')).toBeVisible()
  return canvas
}

export const Sent: StoryObj = {
  name: 'It reads the file for each sheet, and sends it once the app exists (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = await fillIn(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Create' }))
    expect(await canvas.findByText('App a7 holds the spreadsheet.')).toBeVisible()
    expect(calls.filter((call) => call.name !== 'preview-sheet')).toEqual([
      { name: 'create-app', body: { name: 'Shop', sheet: 'Customers' } },
      { name: 'app-spreadsheet', path: '/a7', query: { sheet: 'Customers' }, file: 'shop.xlsx' },
    ])
    expect(calls.filter((call) => call.name === 'preview-sheet').map((call) => call.file)).toEqual(['shop.xlsx', 'shop.xlsx'])
  },
}

export const SentAgain: StoryObj = {
  name: 'A file that did not go is sent again without making the app twice (checks)',
  render: () => <Console failsOnce />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = await fillIn(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Create' }))
    expect(await canvas.findByText('The file was not sent')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Send the file again' }))
    expect(await canvas.findByText('App a7 holds the spreadsheet.')).toBeVisible()
    await waitFor(() => expect(calls.filter((call) => call.name === 'create-app')).toHaveLength(1))
    expect(calls.filter((call) => call.name !== 'preview-sheet').map((call) => call.name)).toEqual(['create-app', 'app-spreadsheet', 'app-spreadsheet'])
  },
}

export const OnAPhone: StoryObj = { ...Sent, name: 'On a phone', tags: ['play', 'phone'] }

export const EndsInItsWords: StoryObj = {
  name: "A file that did not go ends the form in the app's words, with a link to what was made (checks)",
  render: () => <Console failsOnce url="/new-app-ending" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'Shop')
    await userEvent.upload(canvas.getByLabelText('Spreadsheet'), sheetFile())
    expect(await canvas.findByText('12 rows in Orders')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Create' }))
    const alert = await canvas.findByRole('alert')
    expect(alert).toHaveTextContent('Shop is created, but its spreadsheet was not imported: The upload was cut off')
    // The link is in the alert too, so a screen reader reads both
    expect(within(alert).getByRole('link', { name: 'Open its page' })).toHaveAttribute('href', '/new-app?app=a7')
    expect(canvas.queryByRole('button', { name: 'Send the file again' })).toBeNull()
  },
}
