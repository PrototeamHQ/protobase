import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { isApiError } from '@protobase/client'
import type { ResourceModel } from '@protobase/schema'
import { useResourceClients } from '../../data/api-provider'
import { fetchLabels } from '../../live/relation-labels'
import { humanize } from '../../live/naming'
import { useAdminMeta } from '../meta-gate'
import { recordId, walkBlockingTree, type ListAll, type TreeRecord } from './blocking-tree'
import { defaultBatchLimit, treeDeleteOps } from './tree-delete-ops'
import { DeleteTreeDialog, type TreeStage } from './delete-tree-dialog'

// The API's largest page, so a level of the tree takes as few requests as it can
const pageSize = 500

type Run = { stage: 'deleting'; deleted: ReadonlySet<string> } | { stage: 'refused' } | { stage: 'changed' } | { stage: 'unknown' } | { stage: 'failed'; message?: string }

// What a refused batch says happened: a record changed since it was found (`stale` when it is the record itself, the
// last operation), the server refusing it, or no answer that says whether it committed, as for a dropped connection or
// an error from a gateway in front of the server
const outcomeOf = (error: unknown, root: number) => {
  if (!isApiError(error) || error.status >= 500) return 'unknown' as const
  if (error.status === 412) return error.operation === root ? 'stale' as const : 'changed' as const
  return 'refused' as const
}

// How long the ticks show on every row once the batch committed, before the dialog closes
const tickedMs = 800

export type DeleteTreeFlowProps = {
  model: ResourceModel
  /** The record's URL key and title, and its resource's singular name. */
  recordKey: string
  title: string
  noun: string
  /** The version of the record the user saw, `*` for any; without it the record is read first. */
  etag?: string | undefined
  /** Runs when the record itself changed since the user saw it, so nothing was deleted. */
  onStale: () => void
  /** Runs once the record itself is deleted. */
  onDeleted: () => void
  /** Marks the lists of a resource stale, after records of it were deleted. */
  refresh: (resource: string) => void
  onClose: () => void
}

/**
 * The delete of a record that foreign keys can keep from being deleted: it walks the records pointing at it with the
 * user's own access, shows them for the user to check each one, then deletes them, the deepest first, in
 * one batch with the record last, each in the version found, so all of them go or none; when the server refuses it, it
 * says permission errors kept them, and when one changed since, it offers to find them again.
 */
export const DeleteTreeFlow = ({ model, recordKey, title, noun, etag, onStale, onDeleted, refresh, onClose }: DeleteTreeFlowProps) => {
  const { resources, views, deleteBlockers = {}, maxBatchOperations: batchLimit = defaultBatchLimit } = useAdminMeta()
  const clientFor = useResourceClients()
  const queryClient = useQueryClient()
  // The records checked, each with the version it had when checked, so one changed after fails the batch
  const [checked, setChecked] = useState<ReadonlyMap<string, string | undefined>>(new Map())
  const [run, setRun] = useState<Run>()
  const rootId = recordId(model.name, recordKey)

  const listAll: ListAll = async (resource, filter, fields) => {
    const rows: Array<Record<string, unknown>> = []
    let pageToken = ''
    do {
      const page = await clientFor(resource).list(resource, { filter, fields, pageSize, pageToken })
      rows.push(...page.items)
      pageToken = page.nextPageToken
    } while (pageToken)
    return rows
  }

  const walk = useQuery({
    queryKey: ['blocking-tree', model.name, recordKey],
    queryFn: () => walkBlockingTree({ root: { resource: model.name, key: recordKey }, blockers: deleteBlockers, resources, list: listAll }),
    retry: false,
    gcTime: 0,
  })
  const records = walk.data?.records ?? []

  // The names of the tree's records, one list call per resource
  const labels = useQuery({
    queryKey: ['blocking-tree-labels', model.name, recordKey, records.length],
    enabled: records.length > 0,
    gcTime: 0,
    queryFn: async () => {
      const resourcesOf = [...new Set(records.map((record) => record.resource))]
      const named = await Promise.all(resourcesOf.map(async (resource) => {
        const keys = records.filter((record) => record.resource === resource).map((record) => record.key)
        return [resource, await fetchLabels(queryClient, clientFor(resource), resources[resource]!, keys, views[resource])] as const
      }))
      return new Map(named)
    },
  })

  // The tree, the deepest first, and the record last, as one batch: one transaction in one request, so all of it is
  // deleted or, when the server refuses any of it, as for a record the user may not delete or cannot see, none of it
  const confirm = async (order: string[][]) => {
    setRun({ stage: 'deleting', deleted: new Set() })
    const client = clientFor(model.name)
    // Without the version the user saw, the record's current one; when that read fails, nothing was sent
    const version = etag ?? await client.get(model.name, recordKey).then((read) => read.etag, (error: unknown) => {
      setRun({ stage: 'failed', ...(isApiError(error) && { message: error.message }) })
    })
    if (version === undefined) return
    const confirmed = records.map(({ etag: _found, ...record }) => {
      const etag = checked.get(record.id)
      return { ...record, ...(etag !== undefined && { etag }) }
    })
    const ops = treeDeleteOps(order, confirmed, { resource: model.name, key: recordKey, etag: version })
    const outcome = await client.batchWrite(ops).then(() => 'deleted' as const, (error: unknown) => outcomeOf(error, ops.length - 1))
    if (outcome === 'stale') return onStale()
    if (outcome === 'unknown') for (const resource of new Set([model.name, ...records.map((record) => record.resource)])) refresh(resource)
    if (outcome !== 'deleted') return setRun({ stage: outcome })
    for (const resource of new Set(records.map((record) => record.resource))) refresh(resource)
    setRun({ stage: 'deleting', deleted: new Set(records.map((record) => record.id)) })
    await new Promise((resolve) => setTimeout(resolve, tickedMs))
    onDeleted()
  }

  const circular = walk.data?.circular ?? []
  const state: TreeStage = run && run.stage !== 'deleting' ? run
    : run ? { stage: 'choose', records, checked: new Set(checked.keys()), deleting: true, deleted: run.deleted }
    : (walk.isPending || walk.isFetching ? { stage: 'finding' }
      : walk.isError ? { stage: 'not-found', message: walk.error.message }
      : circular.length > 0 ? { stage: 'circular', records: records.filter((record) => circular.includes(record.id)) }
      : records.length + 1 > batchLimit ? { stage: 'too-many', count: records.length + 1, limit: batchLimit }
      : { stage: 'choose', records, checked: new Set(checked.keys()) })

  return (
    <DeleteTreeDialog
      title={title}
      noun={noun}
      rootId={rootId}
      state={state}
      label={(record) => labels.data?.get(record.resource)?.get(record.key) ?? record.key}
      singular={(resource) => views[resource]?.names?.singular ?? humanize(resource)}
      onToggle={(ids, on) => setChecked((current) => {
        const next = new Map(current)
        const found = new Map(records.map((record) => [record.id, record.etag]))
        for (const id of ids) if (!on) next.delete(id); else if (!current.has(id)) next.set(id, found.get(id))
        return next
      })}
      onConfirm={() => void (walk.data && confirm(walk.data.order))}
      onRetry={() => {
        setRun(undefined)
        setChecked(new Map())
        void walk.refetch()
      }}
      onClose={onClose}
    />
  )
}
