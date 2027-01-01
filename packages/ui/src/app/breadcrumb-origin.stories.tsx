import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { App } from './app'
import { overview } from './pages/guide/sales-steps/step-4'
import { salesResources, salesRows, salesViews } from './pages/guide/sales-domain'
import { fakeApi } from './testing/fake-api'

const meta = { title: 'Shell/Breadcrumb to the page before', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })

const phone = { name: 'Phone', styles: { width: '390px', height: '844px' }, type: 'mobile' }

const Sales = () => {
  const [api] = useState(() => fakeApi({ resources: salesResources, views: salesViews, pages: [overview.toModel()], rows: salesRows }))
  return <App client={api.client} auth={session} workspace="Veldhuis Supply" />
}

/** On the real browser history, opened at `address`. */
const renderAt = (address: string) => () => {
  window.history.replaceState({ protobaseIndex: 0 }, '', address)
  return <Sales />
}

const before = '/overview?from=story'
const index = () => (window.history.state as { protobaseIndex: number }).protobaseIndex

/** Opens an order from the overview and checks that the link `wayBack` finds returns to the overview as it was left. */
const checkWayBack = async (canvasElement: HTMLElement, wayBack: () => HTMLElement) => {
  const canvas = within(canvasElement)
  await canvas.findByRole('heading', { name: 'Sales overview' })
  const order = () => canvasElement.querySelector<HTMLAnchorElement>('main a[href="/orders/3"]')
  await waitFor(() => expect(order()).not.toBeNull())
  await userEvent.click(order()!)
  await waitFor(() => expect(window.location.pathname).toBe('/orders/3'))
  await waitFor(() => expect(wayBack()).toHaveAttribute('href', before))
  await userEvent.click(wayBack())
  await canvas.findByRole('heading', { name: 'Sales overview' })
  expect(`${window.location.pathname}${window.location.search}`).toBe(before)
  // The browser's Back, not a new visit
  expect(index()).toBe(0)
}

export const TrailChecks: StoryObj = {
  name: 'A record leads back to the page it was opened from (checks)',
  tags: ['play', '!dev'],
  render: renderAt(before),
  play: async ({ canvasElement }) => {
    const trail = () => within(within(canvasElement).getByRole('navigation', { name: 'Breadcrumb' }))
    await checkWayBack(canvasElement, () => trail().getByRole('link', { name: 'Sales overview' }))
  },
}

export const BackArrowChecks: StoryObj = {
  name: 'The back arrow leads back to the page a record was opened from (checks)',
  tags: ['play', 'phone', '!dev'],
  parameters: { viewport: { options: { phone } } },
  globals: { viewport: { value: 'phone' } },
  render: renderAt(before),
  play: async ({ canvasElement }) => checkWayBack(canvasElement, () => within(canvasElement).getByRole('link', { name: 'Back to Sales overview' })),
}

export const DirectVisitChecks: StoryObj = {
  name: 'A record opened by its address leads to its list (checks)',
  tags: ['play', '!dev'],
  render: renderAt('/orders/3'),
  play: async ({ canvasElement }) => {
    const trail = within(await within(canvasElement).findByRole('navigation', { name: 'Breadcrumb' }))
    expect(await trail.findByRole('link', { name: 'Orders' })).toHaveAttribute('href', '/orders')
    expect(trail.queryByRole('link', { name: 'Sales overview' })).toBeNull()
  },
}
