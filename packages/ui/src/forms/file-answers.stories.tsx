import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type PublicForm } from '@protobase/client'
import { defaultFormPage } from '@protobase/layout'
import { f, formPath, resource, view } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Form with files', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const swaps = resource('swaps')
  .table('swaps')
  .fields({ id: f.integer().readOnly(), old_meter: f.file().capture(), serial: f.text(), signed: f.file().signature().optional() })
  .primaryKey((r) => r.id)
const shown = view<typeof swaps>('swaps').fields((r) => ({ old_meter: r.old_meter.label('Old meter').help('With its reading in sight'), serial: r.serial.label('New serial number'), signed: r.signed.label('Signed by the customer') }))
const fields = ['old_meter', 'serial', 'signed']
const swap: PublicForm = { name: 'meter-swap', access: 'signed_in', version: '3', title: 'Meter swap', thanks: 'Thank you. It is filed.', fields, resource: swaps.toModel(), view: { ...shown.toModel(), createPage: defaultFormPage(fields) as never } }

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })
const pngBytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (char) => char.charCodeAt(0))

// What the story's form created and where its files were uploaded, for its checks
const saved: Array<Record<string, unknown>> = []
const uploads: unknown[] = []

const SwapForm = () => {
  const [client] = useState(() => {
    saved.length = 0
    uploads.length = 0
    const { client } = fakeApi({ resources: [swaps.toModel()], views: [shown.toModel()], rows: { swaps: [] }, forms: [swap], afterWrite: (_, row) => void saved.push(row) })
    return { ...client, uploadToForm: (...[name, question, file, options]: Parameters<typeof client.uploadToForm>) => { uploads.push([name, question, options?.version]); return client.uploadToForm(name, question, file, options) } }
  })
  return (
    <div className="h-screen">
      <App client={client} auth={signedIn} initialUrl={formPath({ name: 'meter-swap' })} />
    </div>
  )
}

export const AskingForFiles: StoryObj = { name: 'A form that asks for a photo and a signature', globals: { viewport: { value: 'mobile360' } }, render: () => <SwapForm /> }

export const AskingForFilesChecks: StoryObj = {
  ...AskingForFiles,
  name: 'A form that asks for a photo and a signature (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'New serial number' }), 'KX-8842')
    await userEvent.upload(canvas.getByLabelText('Choose a photo for Old meter'), new File([pngBytes], 'meter.png', { type: 'image/png' }))
    await canvas.findByText('meter.png')
    expect(uploads).toEqual([['meter-swap', 'old_meter', '3']])
    expect(canvas.getByRole('button', { name: 'Sign here' })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you. It is filed.')
    await waitFor(() => expect(saved).toEqual([expect.objectContaining({ serial: 'KX-8842', old_meter: expect.objectContaining({ name: 'meter.png' }) })]))
  },
}
