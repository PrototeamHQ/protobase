import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient } from '@tanstack/react-query'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, PreconditionFailedError, type BatchOp, type Client } from '@protobase/client'
import { appPath, type ResourceModel, type ViewModel } from '@protobase/schema'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import type { MetaData } from '../../data/meta-data'
import { Router } from '../router'
import { useState } from 'react'
import { Button } from '../../primitives/button'
import { ToastProvider } from '../../toasts'
import { useDeleteFlow, type DeleteTarget } from './use-delete-flow'

const field = (name: string, type: string, extra = {}) => ({ name, column: name, type, nullable: false, readOnly: false, filterable: false, sortable: false, aliases: [], ...extra })

const model = {
  name: 'orders',
  table: { schema: 'sales', name: 'orders' },
  primaryKey: ['id'],
  fields: { id: field('id', 'uuid', { readOnly: true }), number: field('number', 'text'), status: field('status', 'enum', { enumValues: ['draft', 'confirmed'] }), notes: field('notes', 'text', { nullable: true }) },
} as unknown as ResourceModel

const view = { resource: 'orders', names: { singular: 'Order', plural: 'Orders' }, fields: { number: { format: 'code' }, status: { valueLabels: { draft: 'Draft', confirmed: 'Confirmed' }, valueColors: { confirmed: 'blue' } } }, filters: [], layout: [], actions: [] } as unknown as ViewModel

const lines = { name: 'order_lines', table: { schema: 'sales', name: 'order_lines' }, primaryKey: ['id'], fields: { id: field('id', 'uuid'), product: field('product', 'text'), order_id: field('order_id', 'relation', { filterable: true, relation: { resource: 'orders', columns: ['order_id'] } }) } } as unknown as ResourceModel
const linesView = { resource: 'order_lines', names: { singular: 'Order line', plural: 'Order lines' }, fields: {}, filters: [], layout: [], actions: [] } as unknown as ViewModel

// The app's `/meta`, which names the order lines that may keep an order from being deleted.
const adminMeta: MetaData = { etag: '"meta"', appName: 'Protobase', resources: { orders: model, order_lines: lines }, views: { orders: view, order_lines: linesView }, pages: {}, permissions: {} }

const opened = { id: 'o1', number: 'SO-2026-000001', status: 'draft', notes: null }
const changed = { ...opened, status: 'confirmed', notes: 'Call the customer first' }
const target: DeleteTarget = { key: 'o1', title: 'SO-2026-000001', etag: '"v1"', snapshot: opened }

type HarnessProps = {
  remove: (resource: string, key: string, options?: { etag?: string }) => Promise<void>
  get: (resource: string, key: string) => Promise<{ record: Record<string, unknown>; etag: string }>
  onDeleted: () => void
  onReview: () => void
}

const Harness = ({ onDeleted, onReview }: Pick<HarnessProps, 'onDeleted' | 'onReview'>) => {
  const flow = useDeleteFlow({ model, view, onDeleted, onReview })
  return (
    <div className="p-6">
      <Button onClick={() => void flow.start(target)}>Delete order</Button>
      {flow.dialogs}
    </div>
  )
}

// Two orders: the first changed since the list loaded, so only the second, deleted whatever its version, goes through
const bulkTargets: DeleteTarget[] = [target, { key: 'o2', title: 'SO-2026-000002', etag: '*', snapshot: { ...opened, id: 'o2', number: 'SO-2026-000002' } }]

// Shows which orders the bulk delete leaves, as the list keeps them selected
const BulkHarness = () => {
  const flow = useDeleteFlow({ model, view })
  const [left, setLeft] = useState<DeleteTarget[]>()
  return (
    <div className="p-6">
      <Button onClick={() => void flow.startBulk(bulkTargets).then(setLeft)}>Delete 2 orders</Button>
      {left && <p role="status">Left: {left.map((order) => order.title).join(', ') || 'none'}</p>}
      {flow.dialogs}
    </div>
  )
}

/** The record changed after it was opened: a delete with the old version gets a 412, one with `*` goes through. */
const staleVersion = (remove: HarnessProps['remove']) => async (resource: string, key: string, options?: { etag?: string }) => {
  if (options?.etag !== '*') throw new PreconditionFailedError({ type: 'urn:protobase:problem:precondition-failed', title: 'Precondition Failed', status: 412, detail: 'The record changed since it was read' })
  await remove(resource, key, options)
}

const meta = {
  title: 'Delete/Flow',
  tags: ['play'],
  parameters: { layout: 'centered' },
  args: {
    remove: fn(async () => undefined),
    get: fn(async () => ({ record: changed, etag: '"v2"' })),
    onDeleted: fn(),
    onReview: fn(),
  },
  render: ({ remove, get, onDeleted, onReview }) => {
    const client = { remove: staleVersion(remove), get } as unknown as Client
    return (
      <Router initialUrl="/orders">
        <MetaContext.Provider value={adminMeta}>
          <ApiProvider client={client}>
            <ToastProvider>
              <Harness onDeleted={onDeleted} onReview={onReview} />
            </ToastProvider>
          </ApiProvider>
        </MetaContext.Provider>
      </Router>
    )
  },
} satisfies Meta<HarnessProps>

export default meta
type Story = StoryObj<typeof meta>

const openConflictDialog = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  await userEvent.click(canvas.getByRole('button', { name: 'Delete order' }))
  const confirm = await within(document.body).findByRole('dialog', { name: /Delete SO-2026-000001\?/ })
  await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
  return within(document.body).findByRole('dialog', { name: /was changed since you opened it/ })
}

export const DeleteAnywayAfterConflict: Story = {
  play: async ({ canvasElement, args }) => {
    const conflict = await openConflictDialog(canvasElement)
    expect(args.remove).toHaveBeenCalledTimes(0)
    expect(within(conflict).getByText('Status')).toBeVisible()
    expect(within(conflict).getByText('Confirmed')).toBeVisible()
    expect(within(conflict).getByText('Call the customer first')).toBeVisible()

    await userEvent.click(within(conflict).getByRole('button', { name: 'Delete anyway' }))
    await waitFor(() => expect(args.remove).toHaveBeenCalledTimes(1))
    expect(args.remove).toHaveBeenCalledWith('orders', 'o1', { etag: '*' })
    await waitFor(() => expect(args.onDeleted).toHaveBeenCalledTimes(1))
    expect(await within(canvasElement).findByText('SO-2026-000001 deleted')).toBeInTheDocument()
  },
}

export const ReviewChangesKeepsTheRecord: Story = {
  play: async ({ canvasElement, args }) => {
    const conflict = await openConflictDialog(canvasElement)
    await userEvent.click(within(conflict).getByRole('button', { name: 'Review changes' }))
    await waitFor(() => expect(args.onReview).toHaveBeenCalledTimes(1))
    expect(args.remove).not.toHaveBeenCalled()
    expect(args.onDeleted).not.toHaveBeenCalled()
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
  },
}

export const CancelKeepsTheRecord: Story = {
  play: async ({ canvasElement, args }) => {
    await openConflictDialog(canvasElement)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
    expect(args.remove).not.toHaveBeenCalled()
    expect(args.onDeleted).not.toHaveBeenCalled()
  },
}

export const BlockedDeleteNamesWhatPointsAtIt: Story = {
  args: {
    remove: fn(async () => {
      throw new ApiError({ type: 'urn:protobase:problem:conflict', title: 'Conflict', status: 409, detail: 'Other records still point at this record', blockedBy: { resource: 'order_lines', field: 'order_id' } })
    }),
  },
  play: async ({ canvasElement }) => {
    const conflict = await openConflictDialog(canvasElement)
    await userEvent.click(within(conflict).getByRole('button', { name: 'Delete anyway' }))
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Order lines still point at this order.')).toBeInTheDocument()
    expect(canvas.getByText('Could not delete SO-2026-000001')).toBeInTheDocument()
    expect(canvas.getByRole('link', { name: 'Show order lines' })).toHaveAttribute('href', appPath({ kind: 'list', resource: 'order_lines', filter: 'order_id = "o1"' }))
  },
}

const renderBulk = ({ remove, get }: HarnessProps) => (
  <Router initialUrl="/orders">
    <MetaContext.Provider value={adminMeta}>
      <ApiProvider client={{ remove: staleVersion(remove), get } as unknown as Client}>
        <ToastProvider>
          <BulkHarness />
        </ToastProvider>
      </ApiProvider>
    </MetaContext.Provider>
  </Router>
)

export const BulkCancelLeavesEveryOrder: Story = {
  render: renderBulk,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Delete 2 orders' }))
    const confirm = await within(document.body).findByRole('dialog')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Left: SO-2026-000001, SO-2026-000002')
    expect(args.remove).not.toHaveBeenCalled()
  },
}

export const BulkDeleteLeavesTheFailedOrders: Story = {
  render: renderBulk,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Delete 2 orders' }))
    const confirm = await within(document.body).findByRole('dialog')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete 2' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Left: SO-2026-000001')
    expect(args.remove).toHaveBeenCalledWith('orders', 'o2', { etag: '*' })
  },
}

// The same app where the order lines' foreign key keeps an order from being deleted, and the user may delete both
const may = { read: true, create: true, update: true, delete: true, conditional: [] }
const treeMeta: MetaData = { ...adminMeta, permissions: { orders: may, order_lines: may }, deleteBlockers: { orders: { pointing: [{ resource: 'order_lines', field: 'order_id' }] } } }
const orderLines = [{ id: 'l1', product: 'Espresso beans', order_id: 'o1' }, { id: 'l2', product: 'Oat milk', order_id: 'o1' }]

type TreeArgs = { batchWrite: (ops: BatchOp[]) => Promise<unknown>; list: (resource: string, params: { filter?: string }) => Promise<{ items: unknown[]; nextPageToken: string }> }

// `etag` is the version of the order the user saw
const TreeHarness = ({ etag }: { etag: string }) => {
  const flow = useDeleteFlow({ model, view })
  return (
    <div className="p-6">
      <Button onClick={() => void flow.start({ ...target, etag })}>Delete order</Button>
      {flow.dialogs}
    </div>
  )
}

const readChanged = async () => ({ record: changed, etag: '"v2"' })

const renderTree = ({ batchWrite, list }: TreeArgs, meta: MetaData = treeMeta, etag = '*', get: (resource: string, key: string) => Promise<unknown> = readChanged, queryClient?: QueryClient) => (
  <Router initialUrl="/orders">
    <MetaContext.Provider value={meta}>
      <ApiProvider client={{ batchWrite, list, get } as unknown as Client} {...(queryClient && { queryClient })}>
        <ToastProvider>
          <TreeHarness etag={etag} />
        </ToastProvider>
      </ApiProvider>
    </MetaContext.Provider>
  </Router>
)

// Opens the dialog, unless it is open already, checks every record and deletes
const confirmTree = async (canvasElement: HTMLElement, start = true) => {
  if (start) await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete order' }))
  const shown = within(await within(document.body).findByRole('dialog', { name: 'Delete SO-2026-000001 and the records that point at it?' }))
  await userEvent.click(await shown.findByRole('checkbox', { name: 'Select all' }))
  await userEvent.click(shown.getByRole('button', { name: 'Delete 3 records' }))
  return shown
}

export const DeleteWithTheRecordsPointingAtIt: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async () => ({ results: [] })),
    list: fn(async () => ({ items: orderLines, nextPageToken: '' })),
  },
  render: (args) => renderTree(args),
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete order' }))
    const shown = within(await within(document.body).findByRole('dialog', { name: 'Delete SO-2026-000001 and the records that point at it?' }))
    expect(await shown.findByRole('link', { name: /Espresso beans/ })).toHaveAttribute('href', appPath({ kind: 'record', resource: 'order_lines', key: 'l1' }))
    expect(args.list).toHaveBeenCalledWith('order_lines', expect.objectContaining({ filter: 'in(order_id, "o1")', fields: ['id', 'order_id'] }))
    await userEvent.click(shown.getByRole('checkbox', { name: 'Select all' }))
    await userEvent.click(shown.getByRole('button', { name: 'Delete 3 records' }))
    // One batch: the lines first, then the order itself, all in one transaction
    expect(args.batchWrite).toHaveBeenCalledTimes(1)
    expect(args.batchWrite).toHaveBeenCalledWith([
      { op: 'delete', resource: 'order_lines', key: 'l1' },
      { op: 'delete', resource: 'order_lines', key: 'l2' },
      { op: 'delete', resource: 'orders', key: 'o1', etag: '*' },
    ])
    // Once it commits, every row shows its tick together
    expect(await shown.findByRole('img', { name: 'Espresso beans deleted' })).toBeVisible()
    expect(shown.getByRole('img', { name: 'Oat milk deleted' })).toBeVisible()
    expect(await within(canvasElement).findByText('SO-2026-000001 deleted')).toBeInTheDocument()
  },
}

// The user may not delete the second line, so the server refuses the whole batch and nothing is deleted
export const PermissionErrorsDeleteNothing: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async () => {
      throw new ApiError({ type: 'urn:protobase:problem:access-denied', title: 'Forbidden', status: 403, detail: 'You may not delete order_lines', operation: 1 })
    }),
    list: fn(async () => ({ items: orderLines, nextPageToken: '' })),
  },
  render: (args) => renderTree(args),
  play: async ({ canvasElement }) => {
    await confirmTree(canvasElement)
    const refused = within(await within(document.body).findByRole('dialog', { name: 'Could not delete SO-2026-000001' }))
    expect(refused.getByText('Some records could not be automatically deleted because of permission errors, so SO-2026-000001 was kept.')).toBeVisible()
    expect(refused.getByText('Nothing was deleted. Contact your administrator to delete these records.')).toBeVisible()
  },
}

// The server takes 2 operations a batch, so the two lines and the order fit in no one batch and nothing is offered
export const MoreThanTheServerTakes: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async () => ({ results: [] })),
    list: fn(async () => ({ items: orderLines, nextPageToken: '' })),
  },
  render: (args) => renderTree(args, { ...treeMeta, maxBatchOperations: 2 }),
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete order' }))
    const shown = within(await within(document.body).findByRole('dialog', { name: 'Could not delete SO-2026-000001' }))
    expect(shown.getByText('This would delete 3 records at once, more than the 2 one delete can hold.')).toBeVisible()
    expect(shown.queryByRole('checkbox')).toBeNull()
    expect(args.batchWrite).not.toHaveBeenCalled()
  },
}

const stale = (operation: number) => new PreconditionFailedError({ type: 'urn:protobase:problem:precondition-failed', title: 'Precondition Failed', status: 412, detail: 'The record changed since it was read', operation })

// A line changed since it was listed, so the batch deleted nothing; finding them again lists them as they are now
export const ChangedRecordsAreFoundAgain: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async () => {
      throw stale(0)
    }),
    list: fn(async () => ({ items: orderLines, nextPageToken: '' })),
  },
  render: (args) => renderTree(args),
  play: async ({ canvasElement, args }) => {
    await confirmTree(canvasElement)
    const changedNow = within(await within(document.body).findByRole('dialog', { name: 'Could not delete SO-2026-000001' }))
    expect(changedNow.getByText(/changed since they were found, so nothing was deleted/)).toBeVisible()
    await userEvent.click(changedNow.getByRole('button', { name: 'Find again' }))
    const again = within(await within(document.body).findByRole('dialog', { name: 'Delete SO-2026-000001 and the records that point at it?' }))
    expect(await again.findByRole('checkbox', { name: 'Delete Espresso beans' })).not.toBeChecked()
    // The lines pointing at the order were read twice: once at first, once again
    const calls = (args.list as unknown as { mock: { calls: Array<[string, { filter?: string }]> } }).mock.calls
    expect(calls.filter(([, params]) => params.filter === 'in(order_id, "o1")')).toHaveLength(2)
  },
}

// The order itself changed since it was opened: what changed, and Delete anyway deletes it and its lines whatever its version
export const ChangedRecordShowsWhatChanged: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async (ops: BatchOp[]) => {
      const last = ops.at(-1)
      if (last?.op === 'delete' && last.etag === '"v1"') throw stale(ops.length - 1)
      return { results: [] }
    }),
    list: fn(async () => ({ items: orderLines, nextPageToken: '' })),
  },
  render: (args) => renderTree(args, treeMeta, '"v1"'),
  play: async ({ canvasElement, args }) => {
    await confirmTree(canvasElement)
    const conflict = within(await within(document.body).findByRole('dialog', { name: /was changed since you opened it/ }))
    expect(conflict.getByText('Call the customer first')).toBeVisible()
    await userEvent.click(conflict.getByRole('button', { name: 'Delete anyway' }))
    await confirmTree(canvasElement, false)
    await waitFor(() => expect(args.batchWrite).toHaveBeenCalledTimes(2))
    expect(args.batchWrite).toHaveBeenLastCalledWith(expect.arrayContaining([{ op: 'delete', resource: 'orders', key: 'o1', etag: '*' }]))
    expect(await within(canvasElement).findByText('SO-2026-000001 deleted')).toBeInTheDocument()
  },
}

// The order changed since it was opened, then was deleted by someone else: the dialog closes and says why
export const ChangedRecordGoneSince: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async (ops: BatchOp[]) => {
      throw stale(ops.length - 1)
    }),
    list: fn(async () => ({ items: orderLines, nextPageToken: '' })),
  },
  render: (args) => renderTree(args, treeMeta, '"v1"', async () => {
    throw new ApiError({ type: 'urn:protobase:problem:not-found', title: 'Not Found', status: 404, detail: 'There is no order o1' })
  }),
  play: async ({ canvasElement }) => {
    await confirmTree(canvasElement)
    expect(await within(canvasElement).findByText('There is no order o1')).toBeInTheDocument()
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
  },
}

// The order changed since it was opened, and reading it again gets no answer: the dialog closes and says nothing was deleted
export const ChangedRecordUnreadable: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async (ops: BatchOp[]) => {
      throw stale(ops.length - 1)
    }),
    list: fn(async () => ({ items: orderLines, nextPageToken: '' })),
  },
  render: (args) => renderTree(args, treeMeta, '"v1"', async () => {
    throw new TypeError('Failed to fetch')
  }),
  play: async ({ canvasElement }) => {
    await confirmTree(canvasElement)
    expect(await within(canvasElement).findByText('The server could not be reached, so nothing was deleted.')).toBeInTheDocument()
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
  },
}

// The lines are listed again after they were checked, as when the window regains focus, and one changed meanwhile:
// the batch still requires the versions they had when checked, so the server refuses the changed one
const refreshedQueries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
let listedTimes = 0
export const CheckedRecordsKeepTheirVersion: StoryObj<TreeArgs> = {
  args: {
    batchWrite: fn(async () => ({ results: [] })),
    list: fn(async (_resource: string, { filter }: { filter?: string }) => {
      if (filter !== 'in(order_id, "o1")') return { items: orderLines, nextPageToken: '' }
      listedTimes += 1
      return { items: orderLines.map((line) => ({ ...line, etag: line.id === 'l1' && listedTimes > 1 ? '"l1-v2"' : `"${line.id}-v1"` })), nextPageToken: '' }
    }),
  },
  render: (args) => renderTree(args, treeMeta, '*', readChanged, refreshedQueries),
  play: async ({ canvasElement, args }) => {
    listedTimes = 0
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete order' }))
    const shown = within(await within(document.body).findByRole('dialog', { name: 'Delete SO-2026-000001 and the records that point at it?' }))
    await userEvent.click(await shown.findByRole('checkbox', { name: 'Select all' }))
    await refreshedQueries.invalidateQueries({ queryKey: ['blocking-tree'] })
    expect(listedTimes).toBe(2)
    await userEvent.click(await shown.findByRole('button', { name: 'Delete 3 records' }))
    expect(args.batchWrite).toHaveBeenCalledWith([
      { op: 'delete', resource: 'order_lines', key: 'l1', etag: '"l1-v1"' },
      { op: 'delete', resource: 'order_lines', key: 'l2', etag: '"l2-v1"' },
      { op: 'delete', resource: 'orders', key: 'o1', etag: '*' },
    ])
  },
}
