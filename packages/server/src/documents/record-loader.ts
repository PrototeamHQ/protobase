import type { ResourceModel } from '@protobase/schema'
import type { ToolRecords } from '../assistant/records'
import { HttpProblem } from '../problem'
import type { Row } from '../types'

// Records a document's values and conditions reach through relations, read under the caller's access: the keys asked for while
// one condition after another is decided go out together, one list per resource, so a condition repeated on every
// line of a list reads its related records at once, not one by one.

/** A read of the record of `resource` with `key`, `undefined` when there is none or the caller cannot read it. */
export type LoadRecord = (resource: string, key: unknown) => Promise<Row | undefined>

/** The most keys one list asks for: the API's largest page. */
const keysPerList = 500

type Pending = { resolve: (row: Row | undefined) => void; reject: (error: unknown) => void }

const filterValue = (key: unknown) => (typeof key === 'number' || typeof key === 'boolean' ? String(key) : JSON.stringify(String(key)))

// The caller may not make a read, or its record is not there for them; any other failure is the drawing's
const refused = (error: unknown) => error instanceof HttpProblem && [401, 403, 404].includes(error.status)

export const recordLoader = (records: Pick<ToolRecords, 'list' | 'get'>, models: Record<string, ResourceModel>): LoadRecord => {
  const loaded = new Map<string, Promise<Row | undefined>>()
  // The keys asked for since the last lists went out, by resource
  let waiting = new Map<string, Map<string, Pending>>()

  // A caller who may not list a resource may still read a record of it by its key
  const readEach = (resource: string, keys: Map<string, Pending>) =>
    Promise.all([...keys].map(async ([key, pending]) => {
      const found = await records.get(resource, JSON.parse(key)).catch((error: unknown) => {
        if (refused(error)) return undefined
        throw error
      })
      pending.resolve(found?.record)
    }))

  const send = async (resource: string, keys: Map<string, Pending>) => {
    const [keyField] = models[resource]!.primaryKey
    const all = [...keys.keys()]
    for (let start = 0; start < all.length; start += keysPerList) {
      const part = all.slice(start, start + keysPerList)
      const filter = part.map((key) => `${keyField} = ${filterValue(JSON.parse(key))}`).join(' OR ')
      const page = await records.list(resource, { filter, page_size: part.length })
      const found = new Map(page.items.map((row) => [JSON.stringify(row[keyField!]), row]))
      // A key may come back as a number where the relation holds it as text, or the other way round
      const byText = new Map(page.items.map((row) => [String(row[keyField!]), row]))
      for (const key of part) keys.get(key)!.resolve(found.get(key) ?? byText.get(String(JSON.parse(key))))
    }
  }

  const flush = () => {
    const sending = waiting
    waiting = new Map()
    // A failed list fails every condition still waiting on it, which fails the drawing
    for (const [resource, keys] of sending) void send(resource, keys).catch((error: unknown) => (refused(error) ? readEach(resource, keys) : Promise.reject(error))).catch((error: unknown) => keys.forEach((pending) => pending.reject(error)))
  }

  return (resource, key) => {
    if (key === undefined || key === null || key === '') return Promise.resolve(undefined)
    const model = models[resource]
    if (!model || model.primaryKey.length !== 1) throw new Error(`A path reaches ${resource} through a relation, whose key is not one field: not supported`)
    const id = `${resource}\u0000${JSON.stringify(key)}`
    const known = loaded.get(id)
    if (known) return known
    const reading = new Promise<Row | undefined>((resolve, reject) => {
      if (waiting.size === 0) queueMicrotask(flush)
      const keys = waiting.get(resource) ?? new Map<string, Pending>()
      keys.set(JSON.stringify(key), { resolve, reject })
      waiting.set(resource, keys)
    })
    loaded.set(id, reading)
    return reading
  }
}
