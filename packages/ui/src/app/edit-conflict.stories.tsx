import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, PreconditionFailedError } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from './app'
import { fakeApi } from './testing/fake-api'

const meta = { title: 'Record page/Edit conflict', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })
const tickets = resource('tickets').table('tickets').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)
const ticketsView = view<typeof tickets>('tickets').title((r) => r.title).names({ singular: 'Ticket', plural: 'Tickets' })

// Someone else saves another title once the page is open, so the first save here comes too late.
const Ticket = () => {
  const [client] = useState(() => {
    const { client: api } = fakeApi({ resources: [tickets.toModel()], views: [ticketsView.toModel()], rows: { tickets: [{ id: 1, title: 'Flat tyre' }] }, permissions: { tickets: { read: true, create: false, update: true, delete: false, conditional: [] } } })
    let theirs = false
    const update: typeof api.update = async (name, key, patch, etag) => {
      if (!theirs) {
        theirs = true
        await api.update('tickets', key, { title: 'Flat rear tyre' }, etag)
        throw new PreconditionFailedError({ type: 'urn:protobase:problem:precondition-failed', title: 'Precondition Failed', status: 412 })
      }
      return api.update(name, key, patch, etag)
    }
    return { ...api, update }
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/tickets/1" />
    </div>
  )
}

const sign = 'Someone else saved a different value'
const body = () => within(document.body)
const saveMine = async () => {
  const input = await body().findByRole<HTMLInputElement>('textbox', { name: /^Title/ })
  await userEvent.clear(input)
  await userEvent.type(input, 'Puncture')
  await userEvent.click(body().getByRole('button', { name: 'Save' }))
  await userEvent.click(await body().findByRole('button', { name: sign }))
  const menu = within(await body().findByRole('menu', { name: sign }))
  expect(menu.getByText('Flat rear tyre')).toBeVisible()
  return { input, menu }
}

/** The sign beside the label opens what the other person saved; one's own value stays in the field, and Save sends it. */
export const KeepMine: StoryObj = {
  tags: ['play'],
  render: () => <Ticket />,
  play: async () => {
    const { input, menu } = await saveMine()
    await userEvent.click(menu.getByRole('menuitem', { name: 'Keep mine' }))
    await waitFor(() => expect(body().queryByRole('button', { name: sign })).toBeNull())
    expect(input).toHaveValue('Puncture')
    await userEvent.click(body().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(body().getByRole('button', { name: 'Save' })).toBeDisabled())
    expect(input).toHaveValue('Puncture')
  },
}

export const UseTheirs: StoryObj = {
  tags: ['play'],
  render: () => <Ticket />,
  play: async () => {
    const { input, menu } = await saveMine()
    await userEvent.click(menu.getByRole('menuitem', { name: 'Use theirs' }))
    await waitFor(() => expect(input).toHaveValue('Flat rear tyre'))
    expect(body().queryByRole('button', { name: sign })).toBeNull()
    expect(body().getByRole('button', { name: 'Save' })).toBeDisabled()
  },
}
