import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type PublicForm } from '@protobase/client'
import { Banner, Box, FieldInput, formPage, Link, Row, Show, Text } from '@protobase/layout'
import { f, formPath, resource, view } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Form with guidance', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const readings = resource('readings')
  .table('readings')
  .fields({ id: f.integer().readOnly(), co_ppm: f.decimal({ precision: 20, scale: 6 }), notes: f.text().optional() })
  .primaryKey((r) => r.id)
const shown = view<typeof readings>('readings').fields((r) => ({ co_ppm: r.co_ppm.label('CO (ppm)'), notes: r.notes.label('Notes') }))

const button = (to: { href: string; newTab?: boolean }, children: string) => Box({ children: Link({ ...to, variant: 'secondary', className: 'max-sm:min-h-11', children }) })

// As the forms module lays out a question with guidance
const layout = formPage([
  FieldInput({ source: 'co_ppm' }),
  Show({
    when: '@form.co_ppm > 9',
    children: Banner({
      tone: 'warning',
      children: [
        Text({ className: 'whitespace-pre-line', children: 'Measure again after ten minutes.\nStill above 9? Call your supervisor before you leave.' }),
        Row({
          className: 'mt-2 flex-wrap gap-2',
          children: [button({ href: '/api/files/co-steps.pdf', newTab: true }, 'What to do at high CO'), button({ href: 'tel:+31201234567' }, 'Call who is on duty')],
        }),
      ],
    }),
  }),
  FieldInput({ source: 'notes' }),
])
const reading: PublicForm = { name: 'co-reading', access: 'signed_in', version: '1', title: 'CO reading', thanks: 'Thank you.', fields: ['co_ppm', 'notes'], resource: readings.toModel(), view: { ...shown.toModel(), createPage: layout as never } }

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

const Reading = () => {
  const [client] = useState(() => fakeApi({ resources: [readings.toModel()], views: [shown.toModel()], rows: { readings: [] }, forms: [reading] }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={signedIn} initialUrl={formPath({ name: 'co-reading' })} />
    </div>
  )
}

export const AboveTheLimit: StoryObj = {
  name: 'An answer above its limit',
  globals: { viewport: { value: 'mobile360' } },
  render: () => <Reading />,
  play: async ({ canvasElement }) => userEvent.type(await within(canvasElement).findByLabelText(/CO \(ppm\)/), '35'),
}

export const AboveTheLimitChecks: StoryObj = {
  ...AboveTheLimit,
  name: 'An answer above its limit (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const answer = await canvas.findByLabelText(/CO \(ppm\)/)
    await userEvent.type(answer, '9')
    expect(canvas.queryByRole('alert')).toBeNull()
    await userEvent.clear(answer)
    await userEvent.type(answer, '35')
    const guidance = within(await canvas.findByRole('alert'))
    expect(guidance.getByText(/Measure again/)).toBeVisible()
    // The PDF leaves the form and what is filled in where they are
    expect(guidance.getByRole('link', { name: 'What to do at high CO' })).toHaveAttribute('target', '_blank')
    expect(guidance.getByRole('link', { name: 'Call who is on duty' })).toHaveAttribute('href', 'tel:+31201234567')
    const [pdf, call] = guidance.getAllByRole('link').map((link) => link.getBoundingClientRect())
    expect(call!.top - pdf!.bottom).toBeGreaterThanOrEqual(8)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    // It advises: the form is sent all the same
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
  },
}
