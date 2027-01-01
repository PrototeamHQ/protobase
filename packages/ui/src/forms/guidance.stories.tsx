import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type PublicForm } from '@protobase/client'
import { formPage } from '@protobase/layout'
import { formPath } from '@protobase/schema'
import { formLayout } from '../../../modules/modules/forms/form/form-layout'
import type { Question } from '../../../modules/modules/forms/form/question'
import { questionModels } from '../../../modules/modules/forms/form/question-fields'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Form with guidance', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

// Drawn as the forms module lays its questions out
const questions: Question[] = [
  {
    key: 'co_ppm', label: 'CO (ppm)', type: 'number', required: true,
    guidance: [{
      above: '9',
      message: 'Measure again after ten minutes.\nStill above 9? Call your supervisor before you leave.',
      document: { file: 'co-steps', label: 'What to do at high CO' },
      call: { phone: '+31 20 123 4567', label: 'Call who is on duty' },
    }],
  },
  { key: 'seal', label: 'Seal', type: 'choice', required: false, choices: ['Whole', 'Broken'], guidance: [{ answers: ['Broken'], message: 'Replace the seal.' }] },
  { key: 'safe', label: 'Left safe', type: 'yes_no', required: false, guidance: [{ answers: [false], message: 'Close the valve before you leave.' }] },
]
const { resource: readings, view } = questionModels('co-reading', questions)
const reading: PublicForm = {
  name: 'co-reading', access: 'signed_in', answersByQuestion: true, version: '1', title: 'CO reading', thanks: 'Thank you.',
  fields: questions.map(({ key }) => key), resource: readings,
  view: { ...view, createPage: formPage(formLayout(questions, new Map([['co-steps', '/api/files/co-steps.pdf']]))) as never },
}

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

const Reading = ({ locale = 'en' }: { locale?: 'en' | 'nl' }) => {
  const [client] = useState(() => fakeApi({ resources: [readings], views: [view], rows: { [readings.name]: [] }, forms: [reading] }).client)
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
