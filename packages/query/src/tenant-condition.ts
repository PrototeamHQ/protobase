import { sql, type Expression, type SqlBool } from 'kysely'
import type { ResourceModel } from '@protobase/schema'
import { compileFilter } from './compile-filter'
import { QueryError } from './errors'
import { fullModelOf, type Scope } from './scope'

// The rows of the tenants a scope names; it names none with an empty list.
const namedTenants = (model: ResourceModel, column: Expression<unknown>, scope?: Scope): Expression<SqlBool> => {
  if (scope?.tenantValues) {
    if (scope.tenantValues.length === 0) return sql<SqlBool>`false`
    return sql<SqlBool>`${column} in (${sql.join(scope.tenantValues)})`
  }
  if (scope?.tenantValue === undefined) {
    throw new QueryError('missing_tenant', `Resource "${model.name}" is tenant-scoped; pass scope.tenantValue`)
  }
  return sql<SqlBool>`${column} = ${scope.tenantValue}`
}

/**
 * `tenant = value`, or `tenant in (values)`, for tenant models, with `withoutTenant` or null, and nothing for a scope on
 * every tenant; throws when the scope is missing, so a forgotten scope never leaks rows.
 */
export const tenantCondition = (model: ResourceModel, scope?: Scope): Expression<SqlBool> | undefined => {
  const full = fullModelOf(model, scope)
  const tenant = full.tenant ?? model.tenant
  if (!tenant || scope?.everyTenant) return undefined
  const field = Object.hasOwn(full.fields, tenant) ? full.fields[tenant] : undefined
  // The tenant is a column of the table, never a lookup field
  const column = sql<unknown>`${sql.id('t', field?.column ?? tenant)}`
  const named = namedTenants(model, column, scope)
  if (!scope?.withoutTenant) return named
  const none = sql<SqlBool>`${column} is null`
  return scope.withoutTenant === true
    ? sql<SqlBool>`(${named} or ${none})`
    : sql<SqlBool>`(${named} or (${none} and ${compileFilter(full, scope.withoutTenant)}))`
}
