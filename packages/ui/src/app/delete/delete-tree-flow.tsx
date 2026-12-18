import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { isApiError } from '@protobase/client'
import type { ResourceModel } from '@protobase/schema'
import { useResourceClients } from '../../data/api-provider'
import { fetchLabels } from '../../live/relation-labels'
import { humanize } from '../../live/naming'
import { useAdminMeta } from '../meta-gate'
import { recordId, walkBlockingTree, type ListAll, type TreeRecord } from './blocking-tree'
import { deleteInRounds } from './delete-rounds'
import { DeleteTreeDialog, type TreeStage } from './delete-tree-dialog'

// The API's largest page, so a level of the tree takes as few requests as it can
const pageSize = 500

type Run = { stage: 'deleting'; done: number; total: number } | { stage: 'failed'; done: number; total: number; message: string }

export type DeleteTreeFlowProps = {
  model: ResourceModel
  /** The record's URL key and title, and its resource's singular name. */
  recordKey: string
  title: string
  noun: string
  /** Deletes the record itself, once the records pointing at it are gone. */
  deleteRecord: () => Promise<void>
  /** Marks the lists of a resource stale, after records of it were deleted. */
  refresh: (resource: string) => void
  onClose: () => void
}

/**
 * The delete of a record that foreign keys can keep from being deleted: it walks the records pointing at it with the
 * user's own access, shows them for the user to check each one, then deletes them, the deepest first, each through
 * the regular delete, and the record last.
 */
export const DeleteTreeFlow = ({ model, recordKey, title, noun, deleteRecord, refresh, onClose }: DeleteTreeFlowProps) => {
  const { resources, views, permissions, deleteBlockers = {} } = useAdminMeta()
  const clientFor = useResourceClients()
  const queryClient = useQueryClient()
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [run, setRun] = useState<Run>()
  const rootId = recordId(model.name, recordKey)

  const listAll: ListAll = async (resource, filter, fields) => {
    const rows: Array<Record<string, unknown>> = []
    let pageToken = ''
    do {
      const page = await clientFor(resource).list(resource, { filter, fields, pageSize, pageToken, etag: false })
      rows.push(...page.items)
      pageToken = page.nextPageToken
    } while (pageToken)
    return rows
  }

  const walk = useQuery({
    queryKey: ['blocking-tree', model.name, recordKey],
    queryFn: () => walkBlockingTree({ root: { resource: model.name, key: recordKey }, blockers: deleteBlockers, resources, permissions, list: listAll }),
    retry: false,
    gcTime: 0,
  })
  const records = walk.data?.kind === 'tree' ? walk.data.records : []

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

  const confirm = async (order: string[][]) => {
    const total = records.length + 1
    let done = 0
    setRun({ stage: 'deleting', done, total })
    const removeOne = (record: TreeRecord) => clientFor(record.resource).remove(record.resource, record.parts.length === 1 ? record.parts[0]! : record.parts, { etag: '*' })
    try {
      await deleteInRounds(order, records, removeOne, () => {
        done += 1
        setRun({ stage: 'deleting', done, total })
      })
    } catch (error) {
      if (!isApiError(error)) throw error
      setRun({ stage: 'failed', done, total, message: error.message })
      return
    } finally {
      for (const resource of new Set(records.map((record) => record.resource))) refresh(resource)
    }
    await deleteRecord()
  }

  const state: TreeStage = run
    ?? (walk.isPending ? { stage: 'finding' }
      : walk.isError ? { stage: 'not-found', message: walk.error.message }
      : walk.data.kind === 'denied' ? { stage: 'denied', reason: walk.data.reason }
      : { stage: 'choose', records, checked })

  return (
    <DeleteTreeDialog
      title={title}
      noun={noun}
      rootId={rootId}
      state={state}
      label={(record) => labels.data?.get(record.resource)?.get(record.key) ?? record.key}
      singular={(resource) => views[resource]?.names?.singular ?? humanize(resource)}
      onToggle={(ids, on) => setChecked((current) => {
        const next = new Set(current)
        for (const id of ids) if (on) next.add(id); else next.delete(id)
        return next
      })}
      onConfirm={() => void (walk.data?.kind === 'tree' && confirm(walk.data.order))}
      onClose={onClose}
    />
  )
}
