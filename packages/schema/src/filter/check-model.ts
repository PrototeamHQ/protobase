import type {
  CheckedFilter, CompareOp, FieldModel, FieldPath, FilterError, FilterExpr, FilterValue, Literal, ResourceModel, Span,
} from '../model'
import { checkValue } from './check-value'
import { resolveField, type CheckContext } from './check-field'
import { filterError } from './errors'
import { compareOps, isOpaque } from './operators'
import { relatedRefused } from './related'

// The record's field is compared as a column, so it must hold values of the same type
const rowProblem = (ctx: CheckContext, field: FieldModel, name: string) => {
  if (!ctx.row) return { message: `{{${name}}} only stands for a field in a lookup's filter`, hint: 'Write the value itself' }
  const own = Object.hasOwn(ctx.row.fields, name) ? ctx.row.fields[name]! : undefined
  if (!own) return { message: `Unknown field "${name}" of ${ctx.row.name} in {{${name}}}`, hint: `Name a field of ${ctx.row.name}` }
  if (own.lookup) return { message: `{{${name}}} is a lookup field, which has no column to compare with`, hint: `Name a field of ${ctx.row.name}'s own table` }
  return own.type === field.type ? undefined : { message: `Field "${field.name}" is ${field.type}, but {{${name}}} is ${own.type}`, hint: 'Compare fields of the same type' }
}

const value = (ctx: CheckContext, field: FieldModel, node: FilterValue) => {
  const problem = node.kind === 'row' ? rowProblem(ctx, field, node.field) : checkValue(field, node)
  if (problem) ctx.errors.push(filterError('invalid-value', problem.message, problem.hint, node.span))
  return !problem
}

const operatorError = (ctx: CheckContext, message: string, hint: string, span: Span) => {
  ctx.errors.push(filterError('operator-not-allowed', message, hint, span))
}

const isWildcard = (op: CompareOp, node: FilterValue) =>
  (op === '=' || op === '!=') && node.kind === 'string' && node.value.includes('*')

const checkCompare = (ctx: CheckContext, node: Extract<FilterExpr, { kind: 'compare' }>) => {
  const field = resolveField(ctx, node.field, 'filterable')
  if (!field) return undefined
  const allowed = compareOps(field.type)
  if (!allowed.includes(node.op)) {
    operatorError(
      ctx,
      `Operator "${node.op}" is not supported for ${field.type} fields`,
      allowed.length ? `Supported: ${allowed.join(' ')}` : 'Use field:value on json fields, or isNull(field)',
      node.span,
    )
    return undefined
  }
  if (isWildcard(node.op, node.value) && field.type !== 'text') {
    ctx.errors.push(
      filterError('wildcard-not-allowed', `Wildcards are only supported on text fields, not ${field.type}`, 'Remove the "*" or filter a text field', node.value.span),
    )
    return undefined
  }
  if (!isWildcard(node.op, node.value) && !value(ctx, field, node.value)) return undefined
  return { ...node, field }
}

const checkHas = (ctx: CheckContext, node: Extract<FilterExpr, { kind: 'has' }>) => {
  const field = resolveField(ctx, node.field, 'filterable')
  if (!field) return undefined
  if (field.type !== 'json') {
    operatorError(ctx, `":" is only supported on json fields, not ${field.type}`, `Use = on ${field.type} fields, or field:* to test for a value`, node.span)
    return undefined
  }
  return { ...node, field }
}

const checkIn = (ctx: CheckContext, node: Extract<FilterExpr, { kind: 'in' }>) => {
  const field = resolveField(ctx, node.field, 'filterable')
  if (!field) return undefined
  if (isOpaque(field.type)) {
    operatorError(ctx, `in() is not supported for ${field.type} fields`, 'Use field:value on json fields', node.span)
    return undefined
  }
  const valid = node.values.map((literal: Literal) => value(ctx, field, literal))
  return valid.every(Boolean) ? { ...node, field } : undefined
}

const checkText = (ctx: CheckContext, name: string, path: FieldPath) => {
  const field = resolveField(ctx, path, 'filterable')
  if (field && field.type !== 'text') {
    operatorError(ctx, `${name}() only works on text fields, not ${field.type}`, `Field "${field.name}" is ${field.type}`, path.span)
    return undefined
  }
  return field
}

const checkNode = (ctx: CheckContext, node: FilterExpr): CheckedFilter | undefined => {
  switch (node.kind) {
    case 'and':
    case 'or': {
      const args = node.args.map((arg) => checkNode(ctx, arg))
      return args.every((arg) => arg) ? { ...node, args: args as CheckedFilter[] } : undefined
    }
    case 'not': {
      const arg = checkNode(ctx, node.arg)
      return arg && { ...node, arg }
    }
    case 'compare':
      return checkCompare(ctx, node)
    case 'has':
      return checkHas(ctx, node)
    case 'in':
      return checkIn(ctx, node)
    case 'search':
      if (ctx.model.search?.length) return node
      ctx.errors.push(filterError('no-search-fields', 'This resource has no search fields', 'Declare them with .search((r) => [r.title]) in data.ts', node.span))
      return undefined
    case 'present':
    case 'isNull': {
      const field = resolveField(ctx, node.field, 'filterable')
      return field && { ...node, field }
    }
    case 'similar':
    case 'regex': {
      const field = checkText(ctx, node.kind, node.field)
      return field && { ...node, field }
    }
    case 'related':
      ctx.errors.push(relatedRefused(node.span))
      return undefined
    case 'reader':
      return checkReader(ctx, node)
  }
}

// Before anyone reads it, `field = @user.id` is checked as its field compared with some value: one the field can be
// filtered by, with that operator. It stands as the field's presence, which reads the same column.
const checkReader = (ctx: CheckContext, node: Extract<FilterExpr, { kind: 'reader' }>): CheckedFilter | undefined => {
  if (!ctx.sampleReader) {
    ctx.errors.push(filterError('unsupported', `@user.${node.name} is filled in from the session`, 'Only the API reads it, filling it in before it checks the filter', node.span))
    return undefined
  }
  const field = resolveField(ctx, node.field, 'filterable')
  if (!field) return undefined
  const allowed = node.op === 'in' ? !isOpaque(field.type) : compareOps(field.type).includes(node.op)
  if (!allowed) {
    operatorError(ctx, `Operator "${node.op}" is not supported for ${field.type} fields`, 'Compare @user with a field of a type it can be compared with', node.span)
    return undefined
  }
  return { kind: 'present', field, span: node.span }
}

export const checkAgainstModel = (model: ResourceModel, ast: FilterExpr, row?: ResourceModel, sampleReader?: boolean) => {
  const ctx: CheckContext = { model, errors: [], ...(row && { row }), ...(sampleReader && { sampleReader }) }
  const filter = checkNode(ctx, ast)
  if (!filter || ctx.errors.length > 0) {
    return { ok: false, errors: [...ctx.errors].sort((a, b) => a.span.start - b.span.start) } as const
  }
  return { ok: true, filter } as const
}
