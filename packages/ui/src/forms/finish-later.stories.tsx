import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type PublicForm } from '@protobase/client'
import { defaultFormPage, FieldInput, formPage, Step, Steps } from '@protobase/layout'
import { f, formPath, resource, view } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Form finished later', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const readings = resource('readings')
  .table('readings')
  .fields({ id: f.integer().readOnly(), co: f.decimal({ precision: 8, scale: 3 }), room: f.text(), safe: f.boolean() })
  .primaryKey((r) => r.id)
// A reading that was sent is changed on its form, as Edit says
const readingsView = view<typeof readings>('readings')
  .title((r) => r.room)
  .names({ singular: 'Reading', plural: 'Readings' })
  .editOpens({ kind: 'form', form: 'co-reading', submission: '{{id}}' })
  .fields((r) => ({ co: r.co.label('CO (ppm)'), room: r.room.label('Room'), safe: r.safe.label('Left safe') }))
const fields = ['co', 'room', 'safe']
const reading: PublicForm = { name: 'co-reading', access: 'signed_in', drafts: true, title: 'CO reading', thanks: 'Thank you. It is filed.', fields, resource: readings.toModel(), view: { ...readingsView.toModel(), createPage: defaultFormPage(fields) as never } }

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

// What was sent, for the story's checks
const saved: Array<Record<string, unknown>> = []

const Reading = ({ at = formPath({ name: 'co-reading' }), form = reading }: { at?: string; form?: PublicForm }) => {
  const [client] = useState(() => {
    saved.length = 0
    return fakeApi({ resources: [readings.toModel()], views: [readingsView.toModel()], rows: { readings: [{ id: 7, co: '3.5', room: 'Kitchen', safe: true }] }, forms: [form], afterWrite: (_, row) => void saved.push(row) }).client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={signedIn} initialUrl={at} />
    </div>
  )
}

export const FinishLater: StoryObj = { name: 'A form to finish later', globals: { viewport: { value: 'mobile360' } }, render: () => <Reading /> }

export const FinishLaterChecks: StoryObj = {
  ...FinishLater,
  name: 'A form to finish later (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The room is required, and may wait
    await userEvent.type(await canvas.findByRole('textbox', { name: 'CO (ppm)' }), '1.234')
    await userEvent.click(canvas.getByRole('button', { name: 'Finish later' }))

    const unfinished = (await canvas.findByRole('heading', { name: 'Not finished yet' })).closest('section')!
    expect(canvas.getByRole('heading', { name: 'Start a new one' })).toBeVisible()
    const link = within(unfinished).getByRole('link', { name: /CO reading/ })
    expect(link).toHaveAttribute('href', '/-/forms/co-reading?submission=1')
    expect(link).toHaveTextContent('Saved just now')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await userEvent.click(link)

    expect(await canvas.findByRole('textbox', { name: 'CO (ppm)' })).toHaveValue('1.234')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Room' }), 'Boiler room')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you. It is filed.')
    await waitFor(() => expect(saved).toEqual([expect.objectContaining({ co: '1.234', room: 'Boiler room' })]))
  },
}

export const EditedOnItsForm: StoryObj = { name: 'A record whose Edit opens its form', render: () => <Reading at="/readings/7" /> }

export const EditedOnItsFormChecks: StoryObj = {
  ...EditedOnItsForm,
  name: 'A record whose Edit opens its form (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/-/forms/co-reading?submission=7')
    expect(canvas.queryByRole('textbox', { name: 'Room' })).toBeNull()
  },
}

// In two steps, about a record of the app
const about = { resource: 'readings', key: '7', label: 'Reading: Kitchen' }
const inSteps: PublicForm = {
  ...reading,
  about,
  view: {
    ...reading.view,
    createPage: formPage(
      Steps({
        children: [
          Step({ name: 'where', label: 'Where', children: FieldInput({ source: 'room' }) }),
          Step({ name: 'what', label: 'What', children: [FieldInput({ source: 'co' }), FieldInput({ source: 'safe' })] }),
        ],
      }),
    ) as never,
  },
}

export const StepsGoneOnWithChecks: StoryObj = {
  name: 'A form in steps about a record, gone on with (checks)',
  tags: ['play', '!dev'],
  render: () => <Reading form={inSteps} at={formPath({ name: 'co-reading', about })} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Finish later' }))
    await userEvent.click(await canvas.findByRole('link', { name: /CO reading.*Saved/ }))

    // What is typed in one step is still there in the next and back
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Room' }), 'Attic')
    const next = canvas.getByRole('link', { name: 'Next' })
    expect(next).toHaveAttribute('href', '/-/forms/co-reading?submission=1&step=what')
    await userEvent.click(next)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'CO (ppm)' }), '2')
    await userEvent.click(canvas.getByRole('link', { name: 'Back' }))
    expect(await canvas.findByRole('textbox', { name: 'Room' })).toHaveValue('Attic')
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you. It is filed.')
    await waitFor(() => expect(saved).toEqual([expect.objectContaining({ co: '2', room: 'Attic' })]))
  },
}
