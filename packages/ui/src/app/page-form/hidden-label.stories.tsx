import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Checklist, Form, page, Page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form input without a label', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A sign-off whose boxes say what each covers: no label over them, and no lone required mark
const signOff = page(
  'sign-off',
  Page({ title: 'Sign off', children: Form({ submit: 'Approve', call: 'sign_off', children: Checklist({ name: 'checked', label: false, help: 'Only what you tick is covered.', required: true, choices: ['Tests pass', 'Docs updated'] }) }) }),
)

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [signOff.toModel()], rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/sign-off" workspace="Ana's lab" />
    </div>
  )
}

export const NoLabel: StoryObj = { name: 'Boxes that name themselves', render: () => <Lab /> }

export const NoLabelChecks: StoryObj = {
  ...NoLabel,
  name: 'Boxes that name themselves (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('checkbox', { name: 'Tests pass' })).toBeVisible()
    expect(canvas.getByText('Only what you tick is covered.')).toBeVisible()
    expect(canvas.queryByText('*')).toBeNull()
  },
}
