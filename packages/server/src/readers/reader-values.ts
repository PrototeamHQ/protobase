import type { Db } from '@protobase/query'
import type { ReaderContext } from '@protobase/schema'
import type { RequestAccess } from '../request-access'
import type { Row } from '../types'

const contextOf = ({ session, deps }: RequestAccess, db: Db): ReaderContext => {
  const organization = session.organization?.id
  return {
    caller: {
      id: String(session.user.id),
      roles: session.user.roles,
      ...(organization !== undefined && { organization }),
      ...(session.anonymous && { anonymous: true as const }),
    },
    db,
    memberNames: async (ids) => {
      if (ids.length === 0) return {}
      if (deps.appPeople && !session.anonymous && !session.client) {
        const people = await deps.appPeople.list({ ids, limit: ids.length }, String(session.user.id), db)
        return Object.fromEntries(people.flatMap(({ id, name }) => name ? [[id, name]] : []))
      }
      return organization === undefined || !deps.memberNames ? {} : deps.memberNames(organization, ids)
    },
  }
}

/**
 * The rows with the reader fields the caller reads among `columns` (all of them when undefined), each worked out once
 * for the whole page by its code, which reads through `db`: the write's transaction for a record it wrote, so it sees
 * the write and takes no second connection. A value it leaves undefined is `null`. The rows hold the fields it reads.
 */
export const withReaderValues = async (access: RequestAccess, rows: readonly Row[], db: Db, columns?: readonly string[]): Promise<Row[]> => {
  const fields = Object.values(access.model.fields).filter((field) => field.reader && (!columns || columns.includes(field.name)))
  if (fields.length === 0 || rows.length === 0) return [...rows]
  const context = contextOf(access, db)
  const values = await Promise.all(
    fields.map(async (field) => {
      // The registry refuses a reader field without code, so a missing one is a bug
      const definition = access.entry.readers[field.name]
      if (!definition) throw new Error(`Reader field "${field.name}" of "${access.entry.name}" has no code`)
      const found = await definition.compute(rows, context)
      if (found.length !== rows.length) throw new Error(`Reader field "${field.name}" of "${access.entry.name}" gave ${found.length} values for ${rows.length} records: it gives one per record, in their order`)
      return found
    }),
  )
  return rows.map((row, i) => ({ ...row, ...Object.fromEntries(fields.map((field, at) => [field.name, values[at]![i] ?? null])) }))
}
