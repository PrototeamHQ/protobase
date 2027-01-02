import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type PublicForm } from '@protobase/client'
import { FieldInput, formPage, Show } from '@protobase/layout'
import { f, formPath, resource, view } from '@protobase/schema'
import { App } from '../app/app'

const meta = { title: 'Form with conditional questions', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const inspections = resource('form:inspection')
  .table('inspections')
  .fields({ id: f.integer().readOnly(), gas: f.boolean().optional(), reading: f.decimal({ precision: 8, scale: 3 }), vented: f.boolean(), fan: f.text().optional() })
  .primaryKey((r) => r.id)
const inspectionsView = view<typeof inspections>('form:inspection').fields((r) => ({ gas: r.gas.label('There is gas'), reading: r.reading.label('CO (ppm)'), vented: r.vented.label('Vented'), fan: r.fan.label('Which fan') }))
// As the server gives a form kept by question: two questions asked only where there is gas, and one more after the answer to the second
const inspection: PublicForm = {
  name: 'inspection',
  access: 'signed_in',
  answersByQuestion: true,
  version: '3',
  title: 'Inspection',
  thanks: 'Thank you. It is filed.',
  fields: ['gas', 'reading', 'vented', 'fan'],
  resource: inspections.toModel(),
  view: { ...inspectionsView.toModel(), createPage: formPage([FieldInput({ source: 'gas' }), Show({ when: '@form.gas = true', children: [FieldInput({ source: 'reading' }), FieldInput({ source: 'vented' })] }), Show({ when: '@form.vented = true', children: FieldInput({ source: 'fan' }) })]) as never },
}

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

// The bodies the page posts, as they leave the browser
const posted: Array<{ values: Record<string, unknown> }> = []
// As the server refuses a question that shows and has no answer
const unanswered = { type: 'urn:protobase:problem:invalid-record', title: 'Unprocessable Content', status: 422, detail: '"CO (ppm)" needs an answer', errors: [{ field: 'reading', code: 'invalid-value', message: '"CO (ppm)" needs an answer' }] }
const servingForms = () => {
  const real = window.fetch
  posted.length = 0
  window.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (!new URL(request.url).pathname.startsWith('/api/forms/')) return real(input, init)
    if (request.method === 'GET') return Response.json(inspection)
    const body = await request.json()
    posted.push(body)
    if (body.values.gas === true && !body.values.reading) return Response.json(unanswered, { status: 422, headers: { 'content-type': 'application/problem+json' } })
    return new Response(null, { status: 204 })
  }
  return () => { window.fetch = real }
}

export const Conditional: StoryObj = {
  name: 'A form with questions asked after some answers',
  beforeEach: servingForms,
  render: () => <div className="h-screen"><App baseUrl="/api/v1" auth={signedIn} initialUrl={formPath({ name: 'inspection' })} /></div>,
}

export const HiddenAgainChecks: StoryObj = {
  ...Conditional,
  name: 'Questions hidden again after they were answered (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const gas = await canvas.findByLabelText('There is gas')
    expect(canvas.queryByLabelText('CO (ppm)')).toBeNull()
    await userEvent.click(gas)
    const reading = await canvas.findByRole('textbox', { name: 'CO (ppm)' })
    await userEvent.click(canvas.getByLabelText('Vented'))
    await userEvent.type(await canvas.findByLabelText('Which fan'), 'North')

    // One that shows needs its answer
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByText('Enter a number')).toBeVisible()
    expect(reading).toHaveAttribute('aria-invalid', 'true')
    expect(posted).toEqual([{ version: '3', values: { gas: true, vented: true, fan: 'North' } }])

    await userEvent.click(gas)
    await waitFor(() => expect(canvas.queryByRole('textbox', { name: 'CO (ppm)' })).toBeNull())
    // The question after an answer that no longer shows goes with it
    expect(canvas.queryByLabelText('Which fan')).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you. It is filed.')
    expect(posted.slice(1)).toEqual([{ version: '3', values: { gas: false } }])
  },
}

export const ShownChecks: StoryObj = {
  ...Conditional,
  name: 'Questions that show are sent with their answers (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByLabelText('There is gas'))
    await userEvent.type(await canvas.findByRole('textbox', { name: 'CO (ppm)' }), '3.5')
    await userEvent.click(canvas.getByLabelText('Vented'))
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    await canvas.findByRole('status')
    expect(posted).toEqual([{ version: '3', values: { gas: true, reading: '3.5', vented: true } }])
  },
}
