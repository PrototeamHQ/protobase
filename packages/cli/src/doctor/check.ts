import { hasUniqueIndexOn, isUniqueSet, keyColumns } from '../db/keys'
import { tableKey, type DbTable } from '../db/model'
import { checkEnumValues } from '../infer/check-values'
import { typesCompatible } from '../infer/compat'
import { columnDefault } from '../infer/defaults'
import { inferKind } from '../infer/type-map'
import type { ResourceModel } from '@protobase/schema'
import { storedColumns } from '@protobase/schema/internal'

export type Issue = {
  severity: 'error' | 'warning'
  resource: string
  message: string
  suggestion?: string
}

const quoteIdent = (name: string) => (/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replaceAll('"', '""')}"`)

const sameValues = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((v) => b.includes(v))

const checkField = (model: ResourceModel, table: DbTable, name: string): Issue[] => {
  const field = model.fields[name]!
  const issues: Issue[] = []
  const error = (message: string, suggestion?: string): Issue => ({
    severity: 'error',
    resource: model.name,
    message: `${name}: ${message}`,
    ...(suggestion && { suggestion }),
  })
  const columns = storedColumns(field)
  for (const columnName of columns) {
    if (!table.columns.some((c) => c.name === columnName)) {
      issues.push(error(`column "${columnName}" does not exist in ${tableKey(table)}`))
    }
  }
  const column = table.columns.find((c) => c.name === columns[0])
  if (!column) return issues

  const kind = inferKind(column, checkEnumValues(table.checks, column.name))
  if (!typesCompatible(field.type, kind.type)) {
    issues.push(error(`declared ${field.type}, but ${column.name} is ${column.formatted}`))
  } else if (field.type === 'enum' && kind.type === 'enum' && !sameValues(field.enumValues, kind.enumValues)) {
    issues.push({
      severity: 'warning',
      resource: model.name,
      message: `${name}: enum values differ from the database (${kind.enumValues?.join(', ')})`,
    })
  }
  const declared = field.default && 'db' in field.default
  const fallback = columnDefault(column, kind).kind
  if (fallback === 'db' && !field.default) {
    issues.push({
      severity: 'warning',
      resource: model.name,
      message: `${name}: ${column.name} has a database default; add .dbDefault() (or .default(value))`,
    })
  }
  if (declared && fallback !== 'db') {
    issues.push({
      severity: 'warning',
      resource: model.name,
      message: `${name}: declared .dbDefault() but ${column.name} has no default the database computes`,
    })
  }
  return issues
}

// A view cannot declare a key, so the resource's key is taken on trust. A materialized view can carry unique indexes,
// but its columns are never NOT NULL, so only the declared key itself is checked.
const checkKey = (model: ResourceModel, table: DbTable): Issue[] => {
  if (table.kind === 'view') return []
  if (table.kind === 'table' && !keyColumns(table)) {
    return [
      {
        severity: 'error',
        resource: model.name,
        message: `${tableKey(table)} has no primary key or unique NOT NULL index`,
        suggestion: `ALTER TABLE ${quoteIdent(table.schema)}.${quoteIdent(table.name)} ADD PRIMARY KEY (...);`,
      },
    ]
  }
  const columns = model.primaryKey.map((name) => model.fields[name]?.column)
  if (columns.some((c) => c === undefined) || isUniqueSet(table, columns as string[])) return []
  return [
    {
      severity: 'error',
      resource: model.name,
      message: `primary key (${columns.join(', ')}) is not backed by a unique index`,
    },
  ]
}

// A create's conflict on the key is found by `on conflict (columns)`, which Postgres refuses without such an index.
const checkOpenExisting = (model: ResourceModel, table: DbTable): Issue[] => {
  if (!model.openExisting || table.kind !== 'table') return []
  const columns = model.openExisting.map((name) => model.fields[name]!.column)
  if (hasUniqueIndexOn(table, columns)) return []
  return [
    {
      severity: 'error',
      resource: model.name,
      message: `openExisting (${columns.join(', ')}) is not the columns of a unique index, so every create would fail`,
      suggestion: `ALTER TABLE ${quoteIdent(table.schema)}.${quoteIdent(table.name)} ADD UNIQUE (${columns.map(quoteIdent).join(', ')});`,
    },
  ]
}

export const checkResource = (model: ResourceModel, tables: DbTable[]): Issue[] => {
  const schema = model.table.schema ?? 'public'
  const table = tables.find((t) => t.schema === schema && t.name === model.table.name)
  if (!table) {
    return [{ severity: 'error', resource: model.name, message: `table ${schema}.${model.table.name} does not exist` }]
  }
  return [...Object.keys(model.fields).flatMap((name) => checkField(model, table, name)), ...checkKey(model, table), ...checkOpenExisting(model, table)]
}
