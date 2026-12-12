import { quoteIdent } from '../../changes/capture-sql'

/**
 * One side of a comparison in a policy: a column of the row, `text` when the policy casts it to text, as Postgres
 * writes a varchar column compared with text; or a caller constant, as SQL to evaluate once, as the caller.
 */
export type Operand = { column: string; text?: true } | { constant: string }

/**
 * A read policy's condition, as far as the change stream can follow it: the row's columns against caller constants,
 * whose SQL is evaluated when a live token is minted.
 */
export type PolicyTerm =
  | { compare: '=' | '<>' | '<' | '<=' | '>' | '>='; left: Operand; right: Operand }
  | { in: Operand; values: string[] }
  | { isNull: string; negated: boolean }
  | { truthy: string }
  | { constant: string }
  | { and: PolicyTerm[] }
  | { or: PolicyTerm[] }
  | { not: PolicyTerm }

/**
 * A policy's class: `A` compares the row with constants and the caller's own claims, which a live token carries as
 * conditions; `B` reads other rows, such as `EXISTS (...)` or a function of the app's; `C` has no form in the change
 * stream, such as `now()`, `LIKE` or two columns compared.
 */
export type PolicyClass = { class: 'A'; term: PolicyTerm } | { class: 'B' | 'C'; reason: string }

// The parse tree's nodes, as far as the walk reads them.
type Node = Record<string, any>

const comparisons = new Set(['=', '<>', '!=', '<', '<=', '>', '>='])
const callerFunctions = new Set(['auth.uid', 'auth.role', 'auth.email', 'auth.jwt'])
const jsonPaths = new Set(['->', '->>'])
// What the parse tree has of `(select <value>)` alone.
const plainSelect = new Set(['targetList', 'limitOption', 'op'])

const B = (reason: string): PolicyClass => ({ class: 'B', reason })
const C = (reason: string): PolicyClass => ({ class: 'C', reason })

const nameOf = (parts: Node[]) => parts.map((part) => part.String.sval as string).join('.')
const operatorOf = (expr: Node) => nameOf(expr.name)
const quoteLiteral = (text: string) => `'${text.replaceAll("'", "''")}'`

// A constant as SQL: a string, number, boolean or null.
const constantSql = (constant: Node) => {
  if (constant.isnull) return 'null'
  if (constant.sval) return quoteLiteral(constant.sval.sval ?? '')
  if (constant.ival) return String(constant.ival.ival ?? 0)
  if (constant.fval) return constant.fval.fval as string
  if (constant.boolval) return constant.boolval.boolval ? 'true' : 'false'
  return
}

/**
 * A value fixed for one caller, as SQL: a literal, possibly cast; `auth.uid()`, `auth.role()`, `auth.email()` or
 * `auth.jwt()`; a `->` or `->>` path of those with literal keys; `current_setting('request.jwt.claim...')`; or a
 * scalar subquery of one, `(select auth.uid())`. Undefined for anything else.
 */
const callerConstant = (node: Node | undefined): string | undefined => {
  if (!node) return
  if (node.A_Const) return constantSql(node.A_Const)
  if (node.TypeCast) {
    const { arg, typeName } = node.TypeCast
    const value = callerConstant(arg)
    // A cast's modifiers, as `varchar(3)`'s, change the value, so they are kept.
    const modifiers = ((typeName.typmods ?? []) as Node[]).map((modifier) => (modifier.A_Const ? constantSql(modifier.A_Const) : undefined))
    if (value === undefined || typeName.arrayBounds || modifiers.some((modifier) => modifier === undefined)) return
    return `(${value})::${typeName.names.map((part: Node) => quoteIdent(part.String.sval)).join('.')}${modifiers.length > 0 ? `(${modifiers.join(', ')})` : ''}`
  }
  if (node.FuncCall) {
    const name = nameOf(node.FuncCall.funcname)
    const args: Node[] = node.FuncCall.args ?? []
    if (callerFunctions.has(name) && args.length === 0) return `${name.split('.').map(quoteIdent).join('.')}()`
    if (name !== 'current_setting' && name !== 'pg_catalog.current_setting') return
    const values = args.map(callerConstant)
    const setting = args[0]?.TypeCast?.arg?.A_Const?.sval?.sval ?? args[0]?.A_Const?.sval?.sval
    if (typeof setting !== 'string' || !setting.startsWith('request.jwt.claim') || values.some((value) => value === undefined)) return
    return `pg_catalog.current_setting(${values.join(', ')})`
  }
  if (node.A_Expr?.kind === 'AEXPR_OP' && jsonPaths.has(operatorOf(node.A_Expr))) {
    const left = callerConstant(node.A_Expr.lexpr)
    const right = callerConstant(node.A_Expr.rexpr)
    return left === undefined || right === undefined ? undefined : `(${left}) ${operatorOf(node.A_Expr)} (${right})`
  }
  if (node.SubLink?.subLinkType === 'EXPR_SUBLINK') {
    const select = node.SubLink.subselect.SelectStmt
    // Nothing but its one value: a FROM, WHERE, LIMIT, OFFSET, HAVING and the like change what it gives.
    if (!select || Object.keys(select).some((key) => !plainSelect.has(key)) || select.op !== 'SETOP_NONE' || select.targetList?.length !== 1) return
    return callerConstant(select.targetList[0].ResTarget.val)
  }
  return
}

// A column of the row, uncast, as Postgres writes it: one name, or the table's and its own.
const columnOf = (node: Node | undefined) => {
  const fields: Node[] | undefined = node?.ColumnRef?.fields
  if (!fields || fields.length > 2 || !fields.every((field) => field.String)) return
  return fields.at(-1)!.String.sval as string
}

// A column, or one cast to text, as a varchar column compared with text is; undefined for any other expression.
const columnOperand = (node: Node): Operand | undefined => {
  const plain = columnOf(node)
  if (plain) return { column: plain }
  if (!node.TypeCast) return
  const cast = columnOf(node.TypeCast.arg)
  const type = nameOf(node.TypeCast.typeName.names)
  return cast && (type === 'text' || type === 'pg_catalog.text') ? { column: cast, text: true } : undefined
}

const operandOf = (node: Node): Operand | undefined => {
  const column = columnOperand(node)
  if (column) return column
  const constant = callerConstant(node)
  return constant === undefined ? undefined : { constant }
}

// Why a comparison has no form: what its sides are.
const compareReason = (left: Node, right: Node, op: string) => {
  const sides = [left, right]
  if (sides.every((side) => columnOf(side) || columnOf(side.TypeCast?.arg))) return 'compares two columns of the row'
  if (sides.some((side) => columnOf(side.TypeCast?.arg))) return 'compares a column under a cast'
  return `compares an expression with ${op}`
}

const subLinkReason = (kind: string) => (kind === 'EXISTS_SUBLINK' ? 'reads other rows with EXISTS (...)' : kind === 'ANY_SUBLINK' ? 'reads other rows with IN (select ...)' : 'reads other rows in a subquery')

// The elements of `= ANY (ARRAY[...])` or of `IN (...)`.
const listOf = (node: Node): Node[] | undefined => node.List?.items ?? node.A_ArrayExpr?.elements ?? node.TypeCast?.arg?.A_ArrayExpr?.elements

const worst = (classes: PolicyClass[]) => classes.find((one) => one.class === 'C') ?? classes.find((one) => one.class === 'B')

const termOf = (node: Node): PolicyClass => {
  if (node.BoolExpr) {
    const args = (node.BoolExpr.args as Node[]).map(termOf)
    const failed = worst(args)
    if (failed) return failed
    const terms = args.map((arg) => (arg as { term: PolicyTerm }).term)
    if (node.BoolExpr.boolop === 'NOT_EXPR') return { class: 'A', term: { not: terms[0]! } }
    return { class: 'A', term: node.BoolExpr.boolop === 'AND_EXPR' ? { and: terms } : { or: terms } }
  }
  if (node.SubLink) return B(subLinkReason(node.SubLink.subLinkType))
  const constant = callerConstant(node)
  if (constant !== undefined) return { class: 'A', term: { constant } }
  const column = columnOf(node)
  if (column) return { class: 'A', term: { truthy: column } }
  if (node.NullTest) {
    const tested = columnOf(node.NullTest.arg)
    return tested ? { class: 'A', term: { isNull: tested, negated: node.NullTest.nulltesttype === 'IS_NOT_NULL' } } : C('tests an expression for null')
  }
  if (node.FuncCall) {
    const name = nameOf(node.FuncCall.funcname)
    if (!name.includes('.') || name.startsWith('pg_catalog.')) return C(`calls the built-in function ${name}()`)
    return B(`calls the function ${name}(), which may read other rows`)
  }
  if (node.A_Expr) {
    const { kind, lexpr, rexpr } = node.A_Expr
    const op = operatorOf(node.A_Expr)
    if (kind === 'AEXPR_IN' || (kind === 'AEXPR_OP_ANY' && op === '=')) {
      // A caller value in a list of the row's columns, `auth.uid() in (sender_id, receiver_id)`: equal to any of them.
      const value = callerConstant(lexpr)
      const columns = value === undefined ? undefined : listOf(rexpr)?.map(columnOperand)
      if (value !== undefined && columns?.every((one) => one !== undefined)) return { class: 'A', term: { or: columns.map((one) => ({ compare: '=' as const, left: one!, right: { constant: value } })) } }
      const column = columnOperand(lexpr)
      const values = listOf(rexpr)?.map(callerConstant)
      if (!column || !values || values.some((value) => value === undefined)) return C(`compares an expression with a list`)
      return { class: 'A', term: { in: column, values: values as string[] } }
    }
    if (kind === 'AEXPR_OP' && comparisons.has(op)) {
      const left = operandOf(lexpr)
      const right = operandOf(rexpr)
      if (!left || !right || ('column' in left && 'column' in right)) return C(compareReason(lexpr, rexpr, op))
      return { class: 'A', term: { compare: (op === '!=' ? '<>' : op) as '<>', left, right } }
    }
    return C(`uses the operator ${op}`)
  }
  return C(`uses ${Object.keys(node)[0]}`)
}

/** The class of a read policy's `USING` expression, as `pg_get_expr` writes it; `true` for a policy without one. */
export const policyClass = async (using: string | null): Promise<PolicyClass> => {
  if (using === null) return { class: 'A', term: { constant: 'true' } }
  const { parse } = await import('libpg-query')
  const tree = await parse(`select from t where ${using}`)
  const where = (tree.stmts?.[0]?.stmt as Node | undefined)?.SelectStmt?.whereClause
  if (!where) return C('cannot be read')
  return termOf(where)
}
