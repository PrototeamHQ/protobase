import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { FileInput, Form, Input, Page, Select, Text, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// New app: a spreadsheet whose read is refused says so under it, not in the form's box; while another sheet reads, the
// last sheet's preview goes and the reading line is in the app's words

const meta = { title: 'Page form/A file read said under it', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const newApp = page(
  'new-app',
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create',
      call: 'create-app',
      errorTitle: 'Not created',
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        FileInput({
          name: 'preview',
          function: 'preview-sheet',
          label: 'Spreadsheet',
          required: true,
          failure: 'line',
          keepsPreview: false,
          readingText: 'Reading the file',
          query: { sheet: '{{@form.sheet}}' },
          children: [Select({ name: 'sheet', label: 'Sheet', choices: '{{sheets}}' }), Text({ children: '{{rows}} rows in {{sheet}}' })],
        }),
      ],
    }),
  }),
).toModel()

let release: (() => void) | undefined
// The calls the page made, the file's reads and the form's own
const called: string[] = []
const Console = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], pages: [newApp], rows: {} }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      called.push(name)
      if (name !== 'preview-sheet') return { id: 'a7' }
      const sheet = options?.query?.sheet || 'Orders'
      if (options?.raw instanceof File && options.raw.name === 'empty.xlsx') throw new ApiError({ type: 'urn:protobase:problem:refused', title: 'Refused', status: 422, detail: 'Could not read the file' })
      // The second sheet's read waits until the story lets it go
      if (sheet === 'Customers') await new Promise<void>((done) => (release = done))
      return { sheets: ['Orders', 'Customers'], sheet, rows: sheet === 'Orders' ? 12 : 30 }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/new-app" />
    </div>
  )
}

const sheet = (name: string) => new File(['a,b\n1,2\n'], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })

export const Checks: StoryObj = {
  name: 'A refused read is a line under the file that holds the form, and another sheet reading hides the last preview (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    called.length = 0
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'Shop')
    await userEvent.upload(await canvas.findByLabelText('Spreadsheet'), sheet('empty.xlsx'))
    const alert = await canvas.findByRole('alert')
    expect(alert).toHaveTextContent('Could not read the file')
    expect(canvas.queryByText('Not created')).toBeNull()
    // The refused file holds the form, as a read's refusal does wherever it is said
    await userEvent.click(canvas.getByRole('button', { name: 'Create' }))
    expect(called).not.toContain('create-app')
    await userEvent.upload(canvas.getByLabelText('Spreadsheet'), sheet('shop.xlsx'))
    expect(await canvas.findByText('12 rows in Orders')).toBeVisible()
    expect(canvas.queryByRole('alert')).toBeNull()
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Sheet' }), 'Customers')
    expect(await canvas.findByText('Reading the file')).toBeVisible()
    expect(canvas.queryByText('12 rows in Orders')).toBeNull()
    release?.()
    await waitFor(() => expect(canvas.getByText('30 rows in Customers')).toBeVisible())
  },
}
