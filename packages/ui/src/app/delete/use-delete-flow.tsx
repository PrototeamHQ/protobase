import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { PreconditionFailedError, isApiError, type ApiError } from '@protobase/client'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { useClient } from '../../data/api-provider'
import { humanize } from '../../live/naming'
import { useToast } from '../../toasts'
import { useAdminMeta } from '../meta-gate'
import { useAppAddress } from '../use-app-address'
import { blockedDelete } from './blocked-delete'
import { BulkDeleteDialog, ConfirmDeleteDialog, ConflictDialog, type BulkFailure } from './dialogs'
import { DeleteTreeFlow } from './delete-tree-flow'
import { text } from './messages'
import { diffRecords, type FieldChange } from './record-diff'

/** A record to delete: `key` is its URL key, `etag` the version the user saw (when known). */
export type DeleteTarget = { key: string; title: string; etag?: string; snapshot: Record<string, unknown> }

type Flow =
  | { kind: 'confirm'; target: DeleteTarget }
  | { kind: 'tree'; target: DeleteTarget }
  | { kind: 'conflict'; target: DeleteTarget; changes: FieldChange[]; fresh: Record<string, unknown> }
  | { kind: 'bulk-confirm'; targets: DeleteTarget[]; settle: (left: DeleteTarget[] | Promise<DeleteTarget[]>) => void }
  | { kind: 'bulk-running'; done: number; total: number }
  | { kind: 'bulk-done'; total: number; failures: BulkFailure[] }

export type DeleteFlowOptions = {
  model: ResourceModel
  view: ViewModel | undefined
  onDeleted?: (target: DeleteTarget) => void
  /** "Review changes" in the conflict dialog; receives the freshly read record. */
  onReview?: (target: DeleteTarget, fresh: Record<string, unknown>) => void
  /** Brings a soft-deleted record back. Without it, deleting a soft-delete resource offers no Undo. */
  restore?: (target: DeleteTarget) => Promise<void>
}

const concurrency = 4

/**
 * Delete with `If-Match`: hard deletes ask first, soft deletes go straight through (with Undo when `restore` exists),
 * a 412 opens a dialog that says what changed, and bulk deletes confirm once and report each failure.
 */
export const useDeleteFlow = ({ model, view, onDeleted, onReview, restore }: DeleteFlowOptions) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [flow, setFlow] = useState<Flow>()
  const [busy, setBusy] = useState(false)
  const noun = view?.names?.singular ?? humanize(model.name)
  const plural = view?.names?.plural ?? humanize(model.name)
  const { resources, views, deleteBlockers } = useAdminMeta()
  const { href, open } = useAppAddress()

  // A delete other records still point at names them, and links to them when it can filter their list by this record
  const blocked = (error: ApiError, target: DeleteTarget) =>
    error.blockedBy && blockedDelete({ blockedBy: error.blockedBy, resources, views, noun, ...(model.primaryKey.length === 1 && { key: target.key }) })

  const refresh = (resource = model.name) => {
    for (const prefix of ['page', 'list', 'first-page', 'map']) void queryClient.invalidateQueries({ queryKey: [prefix, resource] })
    for (const prefix of ['facets', 'series', 'aggregate', 'histogram', 'count']) void queryClient.invalidateQueries({ queryKey: [prefix, resource] })
  }

  /** Deletes with the given ETag (`*` for any version). Returns false after opening the conflict dialog on a 412. */
  const remove = async (target: DeleteTarget, etag: string | undefined) => {
    const version = etag ?? (await client.get(model.name, target.key)).etag
    try {
      await client.remove(model.name, target.key, { etag: version })
    } catch (error) {
      if (!(error instanceof PreconditionFailedError)) throw error
      return error
    }
    return undefined
  }

  const succeeded = (target: DeleteTarget) => {
    refresh()
    setFlow(undefined)
    onDeleted?.(target)
    toast.show({
      state: 'success',
      title: text('deletedToast', { title: target.title }),
      ...(model.softDelete && restore && {
        action: {
          label: text('undo'),
          onClick: () => {
            void restore(target).then(
              () => {
                refresh()
                toast.show({ state: 'success', title: text('restored', { title: target.title }) })
              },
              (error: unknown) => {
                if (!isApiError(error)) throw error
                refresh()
                toast.show({ state: error.status === 409 ? 'success' : 'error', title: error.status === 409 ? text('alreadyBack', { title: target.title }) : text('couldNotRestore', { title: target.title }), description: error.status === 409 ? undefined : error.message })
              },
            )
          },
        },
      }),
    })
  }

  // The record changed since the user saw it, so nothing was deleted: what changed, to review or delete anyway. When
  // reading it again gets no answer, the browser's fetch rejects with a TypeError, and the dialog closes with a toast
  const stale = async (target: DeleteTarget) => {
    const fresh = await client.get(model.name, target.key).then((read) => read.record, (error: unknown) => {
      if (!(error instanceof TypeError)) throw error
    })
    if (fresh) return setFlow({ kind: 'conflict', target, fresh, changes: diffRecords(model, view, target.snapshot, fresh) })
    setFlow(undefined)
    toast.show({ state: 'error', title: text('couldNotDelete', { title: target.title }), description: text('notReached') })
  }

  // Records foreign keys can keep from being deleted are deleted with the records pointing at them
  const withTree = !model.softDelete && deleteBlockers?.[model.name] !== undefined

  // The server refused: the dialog closes and a toast says why, naming what points at the record when it can
  const failed = (error: unknown, target: DeleteTarget) => {
    if (!isApiError(error)) throw error
    setFlow(undefined)
    const why = blocked(error, target)
    toast.show({
      state: 'error',
      title: text('couldNotDelete', { title: target.title }),
      description: why?.text ?? error.message,
      ...(why?.link && { action: { label: why.link.label, href: href(why.link.to), onNavigate: open } }),
    })
  }

  const attempt = async (target: DeleteTarget, etag: string | undefined) => {
    setBusy(true)
    try {
      if (!(await remove(target, etag))) return succeeded(target)
      await stale(target)
    } catch (error) {
      failed(error, target)
    } finally {
      setBusy(false)
    }
  }

  const deleteQuietly = async (target: DeleteTarget): Promise<BulkFailure | undefined> => {
    try {
      const stale = await remove(target, target.etag)
      return stale ? { title: target.title, message: text('changedSinceLoaded') } : undefined
    } catch (error) {
      if (!isApiError(error)) throw error
      return { title: target.title, message: blocked(error, target)?.text ?? error.message }
    }
  }

  // Resolves to the targets it could not delete
  const runBulk = async (targets: DeleteTarget[]) => {
    const failures: BulkFailure[] = []
    const left: DeleteTarget[] = []
    let done = 0
    setFlow({ kind: 'bulk-running', done, total: targets.length })
    const queue = [...targets]
    const worker = async () => {
      for (let target = queue.shift(); target; target = queue.shift()) {
        const failure = await deleteQuietly(target)
        if (failure) {
          failures.push(failure)
          left.push(target)
        }
        done += 1
        setFlow({ kind: 'bulk-running', done, total: targets.length })
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker))
    refresh()
    setFlow({ kind: 'bulk-done', total: targets.length, failures })
    return left
  }

  const close = () => setFlow(undefined)

  const dialogs: ReactNode = flow && (
    <>
      {flow.kind === 'confirm' && <ConfirmDeleteDialog title={flow.target.title} noun={noun} busy={busy} onCancel={close} onConfirm={() => void attempt(flow.target, flow.target.etag)} />}
      {flow.kind === 'tree' && (
        <DeleteTreeFlow
          model={model}
          recordKey={flow.target.key}
          title={flow.target.title}
          noun={noun}
          etag={flow.target.etag}
          onStale={() => void stale(flow.target).catch((error: unknown) => failed(error, flow.target))}
          onDeleted={() => succeeded(flow.target)}
          refresh={refresh}
          onClose={close}
        />
      )}
      {flow.kind === 'conflict' && (
        <ConflictDialog
          title={flow.target.title}
          changes={flow.changes}
          busy={busy}
          onCancel={close}
          onReview={() => {
            close()
            onReview?.(flow.target, flow.fresh)
          }}
          onDeleteAnyway={() => (withTree ? setFlow({ kind: 'tree', target: { ...flow.target, etag: '*' } }) : void attempt(flow.target, '*'))}
        />
      )}
      {flow.kind === 'bulk-confirm' && (
        <BulkDeleteDialog
          stage="confirm"
          count={flow.targets.length}
          noun={noun}
          plural={plural}
          onCancel={() => {
            close()
            flow.settle(flow.targets)
          }}
          onConfirm={() => flow.settle(runBulk(flow.targets))}
        />
      )}
      {flow.kind === 'bulk-running' && <BulkDeleteDialog stage="running" done={flow.done} total={flow.total} />}
      {flow.kind === 'bulk-done' && <BulkDeleteDialog stage="done" total={flow.total} failures={flow.failures} onClose={close} />}
    </>
  )

  return {
    dialogs,
    /**
     * Soft-delete resources go straight through; others ask first, and one whose records foreign keys can keep from
     * being deleted shows the records pointing at the record, to delete with it.
     */
    start: (target: DeleteTarget) => {
      if (model.softDelete) return attempt(target, target.etag)
      setFlow({ kind: withTree ? 'tree' : 'confirm', target })
    },
    /** Asks once, then resolves to the targets left: all of them when cancelled, those that failed once the run ends. */
    startBulk: (targets: DeleteTarget[]) => new Promise<DeleteTarget[]>((settle) => setFlow({ kind: 'bulk-confirm', targets, settle })),
  }
}
