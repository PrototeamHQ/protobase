import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import { isDatabaseError } from './error-handler'
import type { Entry } from './registry'
import { columnId, filterCondition, keyConditions, scopeConditions, tableId, whereClause } from './sql-parts'
import type { TenantValue } from './types'

/**
 * Checks a batch makes on a record in the database, after deciding in code and before it commits: plain SQL cannot
 * raise, so each check stores its outcome in a setting for the rest of the transaction, and a constant `DO` block
 * after it raises the check's own SQLSTATE unless the outcome is `pass`. The batch fails as a whole, and nothing commits.
 */
const outcome = 'protobase.write_check'

/** The setting the write's statement leaves the written row's key in, as a JSON object of its key columns. */
const writtenKey = 'protobase.written_key'

/** The record the write targets did not meet a record-level filter before the write. */
export const refusedBefore = 'PW001'
/** The record as written did not meet a row filter or record-level filter. */
export const refusedAsWritten = 'PW002'
/** A parent the write names (`.parent()`) does not give the caller the access it needs (`parent-checks.ts`). */
export const refusedByParent = 'PW003'
/** A parent whose record-level rule decided in code changed after the read it decided on. */
export const parentChanged = 'PW004'
/** A parent decided in code is not as decided once the row is written: the write runs again in its transaction. */
export const parentRewritten = 'PW006'
/** The write ranks a record above one it depends on (`rank-check.ts`); the pair is the error's detail. */
export const ranksAbove = 'PW005'

const codes = [refusedBefore, refusedAsWritten, refusedByParent, parentChanged, parentRewritten, ranksAbove]

// Constant: values reach it only through the setting the statement before it sets.
const raiseUnlessPassed = (code: string) =>
  sql`do $$ begin if current_setting(${sql.lit(outcome)}, true) is distinct from 'pass' then raise exception using errcode = ${sql.lit(code)}, message = 'A write check refused the write'; end if; end $$`

/** Fails the batch with `code` unless `passes` holds. */
export const check = (code: string, passes: Expression<SqlBool>): RawBuilder<unknown>[] => [
  sql`select set_config(${outcome}, case when ${passes} then 'pass' else 'fail' end, true)`,
  raiseUnlessPassed(code),
]

/**
 * Fails the batch with `code` when `found`, a text, is not null, and gives that text as the error's detail; the block
 * stays constant, as the text reaches it through the setting.
 */
export const checkNone = (code: string, found: Expression<string | null>): RawBuilder<unknown>[] => [
  sql`select set_config(${outcome}, coalesce(${found}, 'pass'), true)`,
  sql`do $$ begin if current_setting(${sql.lit(outcome)}, true) is distinct from 'pass' then raise exception using errcode = ${sql.lit(code)}, message = 'A write check refused the write', detail = current_setting(${sql.lit(outcome)}, true); end if; end $$`,
]

/**
 * Fails the batch with `refusedBefore` unless the live record with this key meets `filter`; none for no filter. A record
 * that no longer meets `asRead`, the conditions the write's read left it under, passes: gone or changed, the write then
 * finds no row, and its probe answers 404 or 409/412.
 */
export const checkBefore = (entry: Entry, key: readonly (string | number)[], tenant: TenantValue | undefined, asRead: Expression<SqlBool>[], filter?: CheckedFilter) => {
  if (!filter) return []
  const { model } = entry
  const target = [...scopeConditions(model, tenant), ...keyConditions(model, key)]
  const meets = sql<SqlBool>`exists (select from ${tableId(model)} as t${whereClause([...target, ...filterCondition(model, filter)])})`
  const unchanged = sql<SqlBool>`exists (select from ${tableId(model)} as t${whereClause([...target, ...asRead])})`
  return check(refusedBefore, sql<SqlBool>`${meets} or not ${unchanged}`)
}

/**
 * The condition a write's read back (`with written as (...) select ... from written as t`) adds to its `where` to leave
 * the written row's key for `checkWritten`: always true.
 */
export const noteWrittenKey = (entry: Entry) => {
  const parts = entry.model.primaryKey.map((name) => {
    const field = entry.model.fields[name]!
    return sql`${field.column}::text, t.${columnId(field)}`
  })
  return sql<SqlBool>`set_config(${writtenKey}, json_build_object(${sql.join(parts)})::text, true) is not null`
}

const noted = sql`nullif(current_setting(${writtenKey}, true), '')`

/**
 * Fails the batch with `refusedAsWritten` unless the row the write left (`noteWrittenKey`) meets `filter`, as a read
 * of it would; a write that found no row passes, and answers as such. None for no filter.
 */
export const checkWritten = (entry: Entry, tenant: TenantValue | undefined, filter?: CheckedFilter) => {
  if (!filter) return []
  const { model } = entry
  const visible = sql<SqlBool>`exists (select from ${tableId(model)} as t${whereClause([isWritten(model), ...scopeConditions(model, tenant), ...filterCondition(model, filter)])})`
  return check(refusedAsWritten, sql<SqlBool>`${noted} is null or ${visible}`)
}

/**
 * The written row's key column `column` (`noteWrittenKey`), typed as the table's columns are, in a subquery of its own,
 * so a filter's columns name the table's alone; null when the write found no row.
 */
export const writtenColumn = (model: ResourceModel, column: Expression<unknown>) =>
  sql<unknown>`(select w.${column} from json_populate_record(null::${tableId(model)}, ${noted}::json) as w)`

/**
 * Whether the row aliased `t` is the one the write left (`noteWrittenKey`): its key, typed as the table's columns are,
 * in a subquery of its own, so a filter's columns name the table's alone.
 */
export const isWritten = (model: ResourceModel) => {
  const columns = model.primaryKey.map((name) => columnId(model.fields[name]!))
  return sql<SqlBool>`(${sql.join(columns.map((column) => sql`t.${column}`))}) = (select ${sql.join(columns.map((column) => sql`w.${column}`))} from json_populate_record(null::${tableId(model)}, ${noted}::json) as w)`
}

/** The check `error` says refused the write, if a check raised it. */
export const refusedCheck = (error: unknown) =>
  isDatabaseError(error) && codes.includes(error.code) ? error.code : undefined
