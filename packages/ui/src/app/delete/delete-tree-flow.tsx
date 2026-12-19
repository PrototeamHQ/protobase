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

type Run = { stage: 'deleting'; deleted: ReadonlySet<string> } | { stage: 'refused' }

export type DeleteTreeFlowProps = {
  model: ResourceModel
  /** The record's URL key and title, and its resource's singular name. */
  recordKey: string
  title: string
  noun: string
  /** Runs once the record itself is deleted. */
  onDeleted: () => void
  /** Marks the lists of a resource stale, after records of it were deleted. */
  refresh: (resource: string) => void
  onClose: () => void
}

/**
 * The delete of a record that foreign keys can keep from being deleted: it walks the records pointing at it with the
 * user's own access, shows them for the user to check each one, then deletes them, the deepest first, each through
 * the regular delete, and the record last; when the record is still kept, it says permission errors kept some records.
 */
export const DeleteTreeFlow = ({ model, recordKey, title, noun, onDeleted, refresh, onClose }: DeleteTreeFlowProps) => {
  const { resources, views, deleteBlockers = {} } = useAdminMeta()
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

  const remove = (resource: string, parts: Array<string | number>) => clientFor(resource).remove(resource, parts.length === 1 ? parts[0]! : parts, { etag: '*' })

  // The records pointing at it, the deepest first, those the API refuses kept; then the record itself, which a record
  // kept, or one the user cannot see, still keeps
  const confirm = async (order: string[][]) => {
    const deleted = new Set<string>()
    setRun({ stage: 'deleting', deleted: new Set(deleted) })
    await deleteInRounds(order, records, (record) => remove(record.resource, record.parts), (record) => {
      deleted.add(record.id)
      setRun({ stage: 'deleting', deleted: new Set(deleted) })
    })
    for (const resource of new Set(records.map((record) => record.resource))) refresh(resource)
    const kept = await remove(model.name, [recordKey]).then(() => false, (error: unknown) => {
      if (!isApiError(error)) throw error
      return true
    })
    if (!kept) return onDeleted()
    setRun({ stage: 'refused' })
  }

  const state: TreeStage = run?.stage === 'refused' ? run
    : run ? { stage: 'choose', records, checked, deleting: true, deleted: run.deleted }
    : (walk.isPending ? { stage: 'finding' }
      : walk.isError ? { stage: 'not-found', message: walk.error.message }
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
      onConfirm={() => void (walk.data && confirm(walk.data.order))}
      onClose={onClose}
    />
  )
}
