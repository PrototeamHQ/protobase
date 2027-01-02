import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type PublicForm } from '@protobase/client'
import { defaultFormPage } from '@protobase/layout'
import { f, formPath, resource, view } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Form about a record', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const jobs = resource('jobs').table('jobs').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)
const jobsView = view<typeof jobs>('jobs').title((r) => r.title).names({ singular: 'Job', plural: 'Jobs' })
const readings = resource('readings').table('readings').fields({ id: f.integer().readOnly(), co: f.text(), notes: f.text().optional() }).primaryKey((r) => r.id)
const readingsView = view<typeof readings>('readings').fields((r) => ({ co: r.co.label('CO (ppm)'), notes: r.notes.label('Notes') }))

const about = { resource: 'jobs', key: '7', label: 'Job: Boiler service' }
const fields = ['co', 'notes']
const reading: PublicForm = { name: 'co-reading', access: 'signed_in', title: 'CO reading', thanks: 'Thank you. It is filed.', about, fields, resource: readings.toModel(), view: { ...readingsView.toModel(), createPage: defaultFormPage(fields) as never } }
const forms: PublicForm[] = [reading, { ...reading, name: 'meter-swap', title: 'Meter swap' }]

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

// What was sent, and about which record, for the story's checks
const sent: unknown[] = []

const FormsOfJob = ({ job = '7', address = formPath({ about: { resource: 'jobs', key: job } }) }: { job?: string; address?: string }) => {
  const [client] = useState(() => {
    sent.length = 0
    const { client } = fakeApi({ resources: [jobs.toModel(), readings.toModel()], views: [jobsView.toModel(), readingsView.toModel()], rows: { jobs: [{ id: 7, title: 'Boiler service' }], readings: [] }, forms })
    const submitForm: typeof client.submitForm = (...call) => { sent.push([call[0], call[1], call[4]]); return client.submitForm(...call) }
    return { ...client, submitForm }
  })
  return (
    <div className="h-screen">
      <App client={client} auth={signedIn} initialUrl={address} />
    </div>
  )
}

export const FormsToFillIn: StoryObj = { name: 'The forms to fill in on a job', globals: { viewport: { value: 'mobile360' } }, render: () => <FormsOfJob /> }

export const FormsToFillInChecks: StoryObj = {
  ...FormsToFillIn,
  name: 'The forms to fill in on a job (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('link', { name: 'About Job: Boiler service' })).toHaveAttribute('href', '/jobs/7')
    expect(canvas.getByRole('link', { name: 'Meter swap' })).toHaveAttribute('href', '/-/forms/meter-swap?about=jobs%2F7')
    await userEvent.click(canvas.getByRole('link', { name: 'CO reading' }))

    await userEvent.type(await canvas.findByRole('textbox', { name: 'CO (ppm)' }), '3')
    expect(canvas.getByRole('link', { name: 'About Job: Boiler service' })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you. It is filed.')
    expect(canvas.getByRole('link', { name: 'Back to Job: Boiler service' })).toHaveAttribute('href', '/jobs/7')
    await waitFor(() => expect(sent).toEqual([['co-reading', expect.objectContaining({ co: '3' }), expect.objectContaining({ resource: 'jobs', key: '7' })]]))
  },
}

export const BrokenLinkChecks: StoryObj = {
  name: 'A form opened by a link that names no record (checks)',
  tags: ['play', '!dev'],
  render: () => <FormsOfJob address="/-/forms/co-reading?about=jobs" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('This link is broken')).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Send' })).toBeNull()
  },
}

export const NoneToFillIn: StoryObj = { name: 'No forms to fill in', render: () => <FormsOfJob job="8" /> }
