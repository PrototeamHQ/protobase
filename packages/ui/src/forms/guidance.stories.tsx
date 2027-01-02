import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type PublicForm } from '@protobase/client'
import { formPath } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'
import guided from './testing/guidance-form.json'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Form with guidance', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

// What the forms module makes of three questions with guidance, as its own test writes it down (packages/modules/forms.test.ts)
const { fields, resource: readings, view } = guided as unknown as Pick<PublicForm, 'fields' | 'resource' | 'view'>
const reading: PublicForm = { name: 'co-reading', access: 'signed_in', answersByQuestion: true, version: '1', title: 'CO reading', thanks: 'Thank you.', fields, resource: readings, view }

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

const Reading = ({ locale = 'en', answers, onSent }: { locale?: 'en' | 'nl'; answers?: Record<string, unknown>; onSent?: (values: Record<string, unknown>) => void }) => {
  const [client] = useState(() => fakeApi({ resources: [readings], views: [view], rows: { [readings.name]: [] }, forms: [{ ...reading, ...(answers && { submission: { key: '1', etag: '1', draft: true, answers } }) }], ...(onSent && { submitForm: async (_: string, values: Record<string, unknown>) => onSent(values) }) }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={signedIn} locale={locale} initialUrl={formPath({ name: 'co-reading' })} />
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

export const EachKindChecks: StoryObj = {
  name: 'Guidance for a number, a choice and a No (checks)',
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', 'phone', '!dev'],
  render: () => <Reading locale="nl" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const level = await canvas.findByLabelText(/CO \(ppm\)/)
    const said = () => canvas.queryAllByRole('alert').map((alert) => alert.textContent)
    // Nothing is said of a question nobody answered, a No neither
    expect(said()).toEqual([])
    await userEvent.type(level, '8,9')
    await userEvent.selectOptions(canvas.getByLabelText('Seal'), 'Whole')
    expect(said()).toEqual([])
    await userEvent.clear(level)
    await userEvent.type(level, '9,1')
    await waitFor(() => expect(said()).toEqual([expect.stringContaining('Measure again')]))
    await userEvent.selectOptions(canvas.getByLabelText('Seal'), 'Broken')
    await userEvent.click(canvas.getByLabelText('Left safe'))
    await waitFor(() => expect(said()).toEqual([expect.stringContaining('Measure again'), 'Replace the seal.']))
    await userEvent.click(canvas.getByLabelText('Left safe'))
    await waitFor(() => expect(said()).toEqual([expect.stringContaining('Measure again'), 'Replace the seal.', 'Close the valve before you leave.']))
  },
}

const sent = fn()

export const OpenedAgainChecks: StoryObj = {
  name: 'An answer as it was saved, opened again in Dutch (checks)',
  tags: ['play', '!dev'],
  // Below the limit of 9 as it was saved, and above a thousand once somebody types the same in Dutch
  render: () => <Reading locale="nl" answers={{ co_ppm: '1.234' }} onSent={sent} />,
  play: async ({ canvasElement }) => {
    sent.mockClear()
    const canvas = within(canvasElement)
    const level = await canvas.findByLabelText(/CO \(ppm\)/)
    expect(level).toHaveValue('1,234')
    expect(canvas.queryByRole('alert')).toBeNull()
    await userEvent.clear(level)
    await userEvent.type(level, '1.234')
    expect(await canvas.findByRole('alert')).toHaveTextContent('Measure again')
    await userEvent.click(canvas.getByRole('button', { name: 'Verzenden' }))
    await waitFor(() => expect(sent).toHaveBeenCalledWith(expect.objectContaining({ co_ppm: '1234' })))
  },
}
