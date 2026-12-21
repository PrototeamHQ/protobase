import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { isApiError } from '@protobase/client'
import type { ResourceModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { useClient } from '../../data/api-provider'
import { keys } from '../../data/query-keys'
import type { GridRow } from '../../data-grid'
import { recordKey } from '../../live/model-helpers'
import { useToast } from '../../toasts'
import { text } from './messages'

type Patches = ReadonlyMap<string, Partial<GridRow>>

/**
 * The list's edits in place: `patches` holds, by row id, the values saving or saved since the rows loaded, with the
 * ETag each saved row has now. `save` sends one field as a PATCH with the row's ETag, after any save of the same row
 * still under way. A refusal puts the old value back, or the record's current one when someone else changed it, and
 * says why in a toast.
 */
export const useListEdits = (model: ResourceModel) => {
  const client = useClient()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [patches, setPatches] = useState<Patches>(new Map())
  const current = useRef<Patches>(patches)
  const queues = useRef(new Map<string, Promise<void>>())

  const patch = (id: string, values: Partial<GridRow>) => {
    current.current = new Map(current.current).set(id, { ...current.current.get(id), ...values })
    setPatches(current.current)
  }

  // Saves `values`, several fields of the row at once; resolves to the record as saved, or to nothing when refused
  const send = async (row: GridRow, values: Record<string, unknown>): Promise<Record<string, unknown> | undefined> => {
    const key = recordKey(model, row)
    const etag = String(current.current.get(row.id)?.etag ?? row.etag)
    const names = Object.keys(values)
    try {
      const stored = await client.update(model.name, key, values, etag)
      patch(row.id, { ...Object.fromEntries(names.map((each) => [each, stored.record[each]])), etag: stored.etag })
      queryClient.setQueryData(keys.record(model.name, encodeKey(key)), stored)
      void queryClient.invalidateQueries({ queryKey: ['page', model.name] })
      void queryClient.invalidateQueries({ queryKey: ['list', model.name] })
      void queryClient.invalidateQueries({ queryKey: ['map', model.name] })
      void queryClient.invalidateQueries({ queryKey: ['count', model.name] })
      return stored.record
    } catch (error) {
      if (!isApiError(error)) {
        patch(row.id, Object.fromEntries(names.map((each) => [each, row[each]])))
        throw error
      }
      const changed = error.status === 412
      const latest = changed ? await client.get(model.name, key) : undefined
      patch(row.id, latest ? { ...Object.fromEntries(names.map((each) => [each, latest.record[each]])), etag: latest.etag } : Object.fromEntries(names.map((each) => [each, row[each]])))
      const reason = error.errors.find((entry) => names.includes(entry.field ?? ''))?.message ?? error.message
      toast.show({ state: 'error', title: changed ? text('changedBySomeoneElse') : text('couldNotSave'), description: reason })
      return
    }
  }

  /** Saves `values`, fields of `row` by name, as the grid shows it before the edit, in one write; resolves to the record as saved. */
  const saveMany = (row: GridRow, values: Record<string, unknown>) => {
    patch(row.id, values)
    const queued = (queues.current.get(row.id) ?? Promise.resolve()).then(() => send(row, values))
    queues.current.set(row.id, queued.then(() => undefined, () => undefined))
    return queued
  }

  /** Saves `value` as the field `name` of `row`, as the grid shows it before the edit. */
  const save = (row: GridRow, name: string, value: unknown) => saveMany(row, { [name]: value })

  return { patches, save, saveMany }
}
