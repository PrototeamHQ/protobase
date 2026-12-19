import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ReactNode } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import { appPath } from '@protobase/schema'
import { Router } from '../router'
import type { TreeRecord } from './blocking-tree'
import { DeleteTreeDialog, type DeleteTreeDialogProps, type TreeStage } from './delete-tree-dialog'

const record = (resource: string, key: string, parent: string): TreeRecord => ({ id: `${resource}/${key}`, resource, key, parts: [key], parent })

// A company's two orders, the first with two lines and the second with one, and a contact
const records = [
  record('orders', '1042', 'companies/12'),
  record('orders', '1043', 'companies/12'),
  record('contacts', '7', 'companies/12'),
  record('order_lines', '1', 'orders/1042'),
  record('order_lines', '2', 'orders/1042'),
  record('order_lines', '3', 'orders/1043'),
]
const names: Record<string, string> = {
  'orders/1042': 'SO-2026-001042',
  'orders/1043': 'SO-2026-001043',
  'contacts/7': 'Maria Jansen',
  'order_lines/1': 'Espresso beans',
  'order_lines/2': 'Oat milk',
  'order_lines/3': 'Paper cups',
}
const singulars: Record<string, string> = { orders: 'Order', contacts: 'Contact', order_lines: 'Order line' }

const dialog = (state: TreeStage, props: Partial<DeleteTreeDialogProps> = {}) => (
  <DeleteTreeDialog
    title="Acme Trading"
    noun="Company"
    rootId="companies/12"
    state={state}
    label={(shown) => names[shown.id] ?? shown.key}
    singular={(resource) => singulars[resource] ?? resource}
    onToggle={() => undefined}
    onConfirm={() => undefined}
    onRetry={() => undefined}
    onClose={() => undefined}
    {...props}
  />
)

const page = (content: ReactNode) => (
  <Router initialUrl="/companies/12">
    <div className="h-screen bg-surface">{content}</div>
  </Router>
)

// The tree with its checkboxes working, as the flow keeps them
const Choosing = ({ onConfirm }: { onConfirm: () => void }) => {
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const toggle = (ids: string[], on: boolean) => setChecked((current) => new Set(on ? [...current, ...ids] : [...current].filter((id) => !ids.includes(id))))
  return dialog({ stage: 'choose', records, checked }, { onToggle: toggle, onConfirm })
}

const meta = { title: 'Delete/Tree', tags: ['play'], parameters: { layout: 'fullscreen' }, args: { onConfirm: fn() } } satisfies Meta<{ onConfirm: () => void }>
export default meta
type Story = StoryObj<{ onConfirm: () => void }>

const opened = () => within(document.body).findByRole('dialog')

export const Finding: Story = {
  render: () => page(dialog({ stage: 'finding' })),
  play: async () => {
    expect(within(await opened()).getByText('Finding the records that point at it')).toBeVisible()
  },
}

export const EveryBoxBeforeTheDelete: Story = {
  render: ({ onConfirm }) => page(<Choosing onConfirm={onConfirm} />),
  play: async ({ args }) => {
    const shown = within(await opened())
    expect(shown.getByRole('link', { name: /Espresso beans/ })).toHaveAttribute('href', appPath({ kind: 'record', resource: 'order_lines', key: '1' }))
    expect(shown.getByRole('link', { name: /Maria Jansen/ })).toHaveAttribute('href', appPath({ kind: 'record', resource: 'contacts', key: '7' }))
    const deleteAll = shown.getByRole('button', { name: 'Delete 7 records' })
    expect(deleteAll).toBeDisabled()
    await userEvent.click(shown.getByRole('checkbox', { name: 'Delete SO-2026-001042' }))
    expect(deleteAll).toBeDisabled()
    await userEvent.click(shown.getByRole('checkbox', { name: 'Select all' }))
    expect(deleteAll).toBeEnabled()
    await userEvent.click(deleteAll)
    expect(args.onConfirm).toHaveBeenCalledTimes(1)
  },
}

// Confirmed: the button spins while the one batch runs
export const Deleting: Story = {
  render: () => page(dialog({ stage: 'choose', records, checked: new Set(records.map(({ id }) => id)), deleting: true })),
  play: async () => {
    const shown = within(await opened())
    expect(shown.getByRole('checkbox', { name: 'Delete SO-2026-001042' })).toBeDisabled()
    expect(shown.getByRole('button', { name: 'Delete 7 records' })).toBeDisabled()
  },
}

// The batch committed: every row shows its tick together, before the dialog closes
export const Deleted: Story = {
  render: () => page(dialog({ stage: 'choose', records, checked: new Set(records.map(({ id }) => id)), deleting: true, deleted: new Set(records.map(({ id }) => id)) })),
  play: async () => {
    const shown = within(await opened())
    expect(shown.getByRole('img', { name: 'Espresso beans deleted' })).toBeVisible()
    expect(shown.queryByRole('checkbox', { name: 'Delete Espresso beans' })).toBeNull()
  },
}

export const TooManyForOneDelete: Story = {
  render: () => page(dialog({ stage: 'too-many', count: 1201, limit: 1000 })),
  play: async () => {
    expect(within(await opened()).getByText('This would delete 1201 records at once, more than the 1000 one delete can hold.')).toBeVisible()
  },
}

export const PermissionErrors: Story = {
  render: () => page(dialog({ stage: 'refused' })),
  play: async () => {
    const shown = within(await opened())
    expect(shown.getByText('Some records could not be automatically deleted because of permission errors, so Acme Trading was kept.')).toBeVisible()
    expect(shown.getByText('Nothing was deleted. Contact your administrator to delete these records.')).toBeVisible()
    expect(shown.queryByRole('list')).toBeNull()
  },
}

const retry = fn()

export const ChangedSinceFound: Story = {
  render: () => page(dialog({ stage: 'changed' }, { onRetry: retry })),
  play: async () => {
    const shown = within(await opened())
    expect(shown.getByText('Some of these records changed since they were found, so nothing was deleted. Find them again to see them as they are now.')).toBeVisible()
    await userEvent.click(shown.getByRole('button', { name: 'Find again' }))
    expect(retry).toHaveBeenCalledOnce()
  },
}

export const NoAnswer: Story = {
  render: () => page(dialog({ stage: 'unknown' })),
  play: async () => {
    expect(within(await opened()).getByText('The server did not say whether the delete went through. Reload the page to see whether Acme Trading is still there.')).toBeVisible()
  },
}

export const InACircle: Story = {
  render: () => page(dialog({ stage: 'circular', records: [record('orders', '1042', 'companies/12'), record('orders', '1043', 'orders/1042')] })),
  play: async () => {
    const shown = within(await opened())
    expect(shown.getByText(/These records point at each other in a circle/)).toBeVisible()
    expect(shown.getByRole('link', { name: /SO-2026-001043/ })).toHaveAttribute('href', appPath({ kind: 'record', resource: 'orders', key: '1043' }))
    expect(shown.queryByRole('button', { name: /^Delete/ })).toBeNull()
  },
}

// The record has nothing pointing at it after all: while the delete runs, the plain question cannot be sent again
export const DeletingOnlyTheRecord: Story = {
  render: () => page(dialog({ stage: 'choose', records: [], checked: new Set(), deleting: true })),
  play: async () => {
    const shown = within(await opened())
    expect(shown.getByRole('button', { name: /Delete 1 record/ })).toBeDisabled()
    expect(shown.queryByRole('button', { name: 'Cancel' })).toBeNull()
  },
}

// While the batch runs, a record's link neither leaves the page nor closes the dialog
const closeWhileDeleting = fn()

export const LinksWaitWhileDeleting: Story = {
  render: () => page(dialog({ stage: 'choose', records, checked: new Set(records.map(({ id }) => id)), deleting: true }, { onClose: closeWhileDeleting })),
  play: async () => {
    const shown = within(await opened())
    await userEvent.click(shown.getByRole('link', { name: /Espresso beans/ }))
    expect(closeWhileDeleting).not.toHaveBeenCalled()
    expect(await opened()).toBeVisible()
  },
}

// Finding the records failed: the reason, and a way to look again
const findAgain = fn()

export const CouldNotFindThem: Story = {
  render: () => page(dialog({ stage: 'not-found', message: 'The query ran too long.' }, { onRetry: findAgain })),
  play: async () => {
    const shown = within(await opened())
    expect(shown.getByText('Could not find the records that point at it. The query ran too long.')).toBeVisible()
    await userEvent.click(shown.getByRole('button', { name: 'Find again' }))
    expect(findAgain).toHaveBeenCalledOnce()
  },
}

// Reading the record before the delete failed, so nothing was sent
export const ReadFailed: Story = {
  render: () => page(dialog({ stage: 'failed' })),
  play: async () => {
    expect(within(await opened()).getByText('The server could not be reached, so nothing was deleted.')).toBeVisible()
  },
}
