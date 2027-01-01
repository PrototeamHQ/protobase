import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { ScanButton } from './scan-button'
import { holdBeforeCamera } from './testing/fake-camera'

const meta = { title: 'Primitives/Scan' } satisfies Meta
export default meta

const Codes = () => {
  const [codes, setCodes] = useState<string[]>([])
  useEffect(() => holdBeforeCamera('BV-15'), [])
  return (
    <div className="flex flex-col items-start gap-3">
      <ScanButton several onCode={(code) => setCodes((before) => [...before, code])} />
      <p>{codes.join(', ')}</p>
    </div>
  )
}

/** Opens the camera, and adds each code held before it. */
export const Several: StoryObj = { render: () => <Codes /> }

/** A code that stays before the camera counts once, the camera stays open for the next, and Done closes it. */
export const SeveralChecks: StoryObj = {
  ...Several,
  name: 'Several (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const body = within(document.body)
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Scan a barcode or QR code' }))
    const dialog = within(await body.findByRole('dialog', { name: 'Scan a code' }))
    expect(await dialog.findByText('1 read: BV-15', undefined, { timeout: 10_000 })).toBeVisible()
    expect(dialog.getByLabelText("The camera's picture")).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }))
    expect(body.queryByRole('dialog')).toBeNull()
    expect(within(canvasElement).getByText('BV-15')).toBeVisible()
  },
}
