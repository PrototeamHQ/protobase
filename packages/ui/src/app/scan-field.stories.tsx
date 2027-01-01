import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { f, l, resource, view } from '@protobase/schema'
import { holdBeforeCamera } from '../scan/testing/fake-camera'
import { App } from './app'
import { fakeApi } from './testing/fake-api'

const meta = { title: 'Record page/Scan a code', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const parts = resource('parts')
  .table('parts')
  .fields({ id: f.integer().filterable().sortable(), name: f.text().filterable(), code: f.text().filterable() })
  .primaryKey((r) => r.id)

const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().filterable().sortable(), name: f.text(), serial_number: f.text().optional(), part_id: f.relation('parts').optional().filterable() })
  .primaryKey((r) => r.id)

const partsView = view<typeof parts>('parts')
  .title((r) => r.name)
  .names({ singular: 'Part', plural: 'Parts' })

const machinesView = view<typeof machines>('machines')
  .title((r) => r.name)
  .names({ singular: 'Machine', plural: 'Machines' })
  .fields((r) => ({ serial_number: r.serial_number.label('Serial number').scan(), part_id: r.part_id.label('Part').scan({ by: 'code' }) }))
  .layout((r) => [l.section('Machine', [r.name, r.serial_number, r.part_id])])

/** The rows the fake server holds, so a play can check what a save stored. */
let stored: Record<string, Array<Record<string, unknown>>> = {}

/** Holds `code` before the camera, as a QR code. */
const Machine = ({ code }: { code: string }) => {
  useEffect(() => holdBeforeCamera(code), [code])
  const [client] = useState(() => {
    const api = fakeApi({
      resources: [parts.toModel(), machines.toModel()],
      views: [partsView.toModel(), machinesView.toModel()],
      rows: {
        parts: [
          { id: 1, name: 'Ball valve', code: 'BV-15' },
          { id: 2, name: 'Pump seal', code: 'PS-20' },
        ],
        machines: [{ id: 1, name: 'Boiler', serial_number: null, part_id: null }],
      },
    })
    stored = api.rows
    return api.client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/machines/1" />
    </div>
  )
}

/** The button beside a field opens the camera, and the code held before it fills the field or picks the record that has it. */
export const FillsTheForm: StoryObj = {
  tags: ['play'],
  render: () => <Machine code="PS-20" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const serial = await canvas.findByRole('textbox', { name: 'Serial number' })
    const [scanSerial, scanPart] = canvas.getAllByRole('button', { name: 'Scan a barcode or QR code' })
    await userEvent.click(scanSerial!)
    await waitFor(() => expect(serial).toHaveValue('PS-20'), { timeout: 10_000 })
    await userEvent.click(scanPart!)
    await waitFor(() => expect(canvas.getByRole('combobox', { name: 'Part' })).toHaveValue('Pump seal'), { timeout: 10_000 })
    expect(within(document.body).queryByRole('dialog')).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(stored.machines![0]).toMatchObject({ serial_number: 'PS-20', part_id: 2 }))
  },
}
