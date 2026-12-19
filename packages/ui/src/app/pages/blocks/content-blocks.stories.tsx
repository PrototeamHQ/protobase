import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Banner, CodeBlock, compileReadPlan, CopyButton, Link, Menu, Row, Text, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Copy, code, menu and banner', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A hosted app's page: a notice that its payments are tests, its sample data to copy, its address to copy, and a menu
// of where to read on and what to do

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), address: f.text(), sample: f.text().optional(), status: f.text() })
  .primaryKey((r) => r.id)

const blocks = [
  Banner({ tone: 'success', title: 'Payment received', param: 'checkout', value: 'done', children: Text({ children: 'Your plan is active from today.' }) }),
  Banner({ tone: 'warning', title: 'Test payments', children: Text({ children: 'Cards are not charged on this app.' }) }),
  Row({ children: [Text({ children: 'Address: {{address}}' }), CopyButton({ source: 'address', label: 'Copy address' })] }),
  CodeBlock({ source: 'sample', emptyText: 'No sample data' }),
  Menu({
    label: 'More',
    children: [Link({ href: 'https://example.com/docs/apps', children: 'Read the docs' }), Link({ to: { kind: 'list', resource: 'apps' }, children: 'All apps' }), Action({ name: 'pause' })],
  }),
]
const models = { apps: apps.toModel() }

// The server plans each block tree for its caller; the fake one serves the views as given, so the story plans them as the server would
const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'apps' }).plan } : item)
const withPlans = (model: ViewModel): ViewModel => ({ ...model, layout: model.layout.map(planned) })

const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .title((r) => r.name)
  .actions((a) => [a.update('pause', { label: 'Pause', confirm: 'Pause this app?', set: { status: 'paused' }, when: "status = 'running'" })])
  .layout((r) => [...blocks.map((block) => l.blocks(block)), l.section('App', [r.name, r.status])])

const sample = 'id,title,total\n1,"A very long title that wraps on a phone rather than pushing the page sideways",120.00\n2,Second,8.50'

/** The rows the fake server holds, so a play can check what an action wrote. */
let stored: Record<string, Array<Record<string, unknown>>> = {}

/** The page at `start`, in the browser's own history, so a play can check the address the page leaves. */
const AppPage = ({ start }: { start: string }) => {
  useState(() => window.history.replaceState(null, '', start))
  const [api] = useState(() => {
    const created = fakeApi({ resources: Object.values(models), views: [withPlans(appsView.toModel())], rows: { apps: [{ id: 1, name: 'Shop', address: 'shop.example.app', sample, status: 'running' }] } })
    stored = created.rows
    return created
  })
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} />
    </div>
  )
}

const desktop = { name: 'Desktop 1280', styles: { width: '1280px', height: '800px' }, type: 'desktop' }
const phone = { name: 'Phone 390', styles: { width: '390px', height: '844px' }, type: 'mobile' }
const atDesktop = { parameters: { viewport: { options: { desktop } } }, globals: { viewport: { value: 'desktop' } } }
const atPhone = { parameters: { viewport: { options: { phone } } }, globals: { viewport: { value: 'phone' } } }

/** The app's page as it opens after a payment's return, with its notice. */
export const AfterCheckout: StoryObj = { ...atDesktop, name: 'After a payment, with its notice', render: () => <AppPage start="/apps/1?checkout=done" /> }

/** The same page on a phone: the sample wraps and Copy sits under it. */
export const OnAPhone: StoryObj = { ...atPhone, name: 'On a phone', tags: ['phone'], render: () => <AppPage start="/apps/1" /> }

export const NoticeChecks: StoryObj = {
  ...AfterCheckout,
  name: 'An address notice shows once and leaves the address (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Payment received')).toBeVisible()
    await waitFor(() => expect(window.location.search).toBe(''))
    expect(canvas.getByText('Payment received')).toBeVisible()
    expect(within(canvas.getByRole('alert')).getByText('Test payments')).toBeVisible()
  },
}

export const CopyChecks: StoryObj = {
  ...AfterCheckout,
  name: 'Copy copies the field and says so (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const writeText = fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await userEvent.click(await canvas.findByRole('button', { name: 'Copy address' }))
    expect(writeText).toHaveBeenCalledWith('shop.example.app')
    expect(await canvas.findByRole('button', { name: 'Copied' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenLastCalledWith(sample)
  },
}

export const CopyRefusedChecks: StoryObj = {
  ...AfterCheckout,
  name: 'Where the browser refuses the clipboard, Copy shows the text to copy by hand (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) } })
    await userEvent.click(await canvas.findByRole('button', { name: 'Copy address' }))
    const refused = await canvas.findByText(/did not let the page copy it/)
    expect(within(refused.closest<HTMLElement>('[role="alert"]')!).getByText('shop.example.app')).toBeVisible()
  },
}

export const MenuChecks: StoryObj = {
  ...AfterCheckout,
  name: "A menu's links are real links, and its action asks after the menu closes (checks)",
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(await canvas.findByRole('button', { name: 'More' }))
    const menu = await page.findByRole('menu', { name: 'More' })
    expect(within(menu).getByRole('menuitem', { name: 'Read the docs' })).toHaveAttribute('href', 'https://example.com/docs/apps')
    expect(within(menu).getByRole('menuitem', { name: 'All apps' })).toHaveAttribute('href', '/apps')
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Pause' }))
    await waitFor(() => expect(page.queryByRole('menu')).toBeNull())
    const ask = await page.findByRole('dialog')
    expect(within(ask).getByText('Pause this app?')).toBeVisible()
    await userEvent.click(within(ask).getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(stored.apps![0]).toMatchObject({ status: 'paused' }))
  },
}

export const PhoneChecks: StoryObj = {
  ...OnAPhone,
  name: 'On a phone the sample wraps, the page does not scroll sideways, and the menu is a sheet (checks)',
  tags: ['play', '!dev', 'phone'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText(/A very long title/)).toBeVisible()
    expect(canvas.queryByText('Payment received')).toBeNull()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await userEvent.click(canvas.getByRole('button', { name: 'More' }))
    const sheet = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'More' })
    expect(within(sheet).getByRole('menuitem', { name: 'Read the docs' })).toBeVisible()
  },
}
