import type { BatchOp } from '@protobase/client'
import type { TreeRecord } from './blocking-tree'

/** The most operations one `:batchWrite` takes when `/meta` does not say: the server's default `maxBatchOperations`. */
export const defaultBatchLimit = 1000

/**
 * The deletes of one batch that removes the tree and then its record: the rounds' records in order, so none is
 * deleted while another still points at it, and the record last. One transaction, so all of them go or none.
 */
export const treeDeleteOps = (order: string[][], records: TreeRecord[], root: { resource: string; key: string }): BatchOp[] => {
  const byId = new Map(records.map((record) => [record.id, record]))
  const tree = order.flat().map((id): BatchOp => {
    const { resource, parts } = byId.get(id)!
    return { op: 'delete', resource, key: parts.length === 1 ? parts[0]! : parts }
  })
  return [...tree, { op: 'delete', resource: root.resource, key: root.key }]
}
