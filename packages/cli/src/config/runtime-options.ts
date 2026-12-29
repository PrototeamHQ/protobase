import { expectedOption, optionType, optionValues, unknownOption } from '@protobase/config/internal'
import { isSchedule } from '@protobase/server/internal/config'
import { z } from 'zod'
import { envValue } from './env-values'
import { suggestOption } from './option-suggestion'
import schema from './runtime-schema.json' with { type: 'json' }

type RuntimeSchema = {
  $ref?: string
  type?: string
  format?: string
  example?: string
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  const?: unknown
  enum?: readonly unknown[]
  anyOf?: RuntimeSchema[]
  items?: RuntimeSchema | RuntimeSchema[]
  properties?: Record<string, RuntimeSchema | undefined>
  required?: string[]
  additionalProperties?: boolean | RuntimeSchema
}

export type ConfigIssue = { path: string; message: string }

const definitions: Record<string, RuntimeSchema> = schema.definitions
const definition = (rule: RuntimeSchema): RuntimeSchema => {
  if (!rule.$ref) return rule
  const found = definitions[rule.$ref.slice('#/definitions/'.length)]
  if (!found) throw new Error(`Invalid generated config schema reference: ${rule.$ref}`)
  return rule.example ? { ...found, example: rule.example } : found
}

const objectValue = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const plainObject = (value: unknown): value is Record<string, unknown> =>
  objectValue(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
const environmentReference = (value: unknown): value is Record<string, unknown> => plainObject(value) && Object.hasOwn(value, '$env')

const kind = (value: unknown) => Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value
const valueType = (rule: RuntimeSchema) => rule.type === 'integer' ? 'number' : rule.type
const hasKind = (rule: RuntimeSchema, value: unknown) =>
  (!rule.type || valueType(rule) === kind(value)) && (valueType(rule) !== 'number' || Number.isFinite(value))

const literals = (rule: RuntimeSchema) => rule.enum ?? (Object.hasOwn(rule, 'const') ? [rule.const] : [])
const numeric = (rule: RuntimeSchema) => {
  const shape = definition(rule)
  const variants = shape.anyOf?.map(definition) ?? [shape]
  return variants.every((variant) => valueType(variant) === 'number'
    || (literals(variant).length > 0 && literals(variant).every((value) => typeof value === 'number')))
}
const coerceNumber = z.coerce.number()
const numericProblem = (rule: RuntimeSchema, value: number) => {
  if (rule.type === 'integer' && !Number.isInteger(value)) return 'Expected a whole number.'
  if (rule.minimum !== undefined && value < rule.minimum) return `Use a number of at least ${rule.minimum}.`
  if (rule.maximum !== undefined && value > rule.maximum) return `Use a number of at most ${rule.maximum}.`
  if (rule.exclusiveMinimum !== undefined && value <= rule.exclusiveMinimum) return `Use a number above ${rule.exclusiveMinimum}.`
}
const exampleOf = (rule: RuntimeSchema) => rule.example ? ` For example, write ${rule.example}.` : ''
const choices = (rule: RuntimeSchema) => literals(rule).map((value) => JSON.stringify(value))
const expected = (rules: RuntimeSchema[]) => {
  const allowed = rules.flatMap(literals)
  return rules.every((rule) => literals(rule).length)
    ? optionValues([...new Set(allowed)])
    : expectedOption(rules.flatMap((rule) => rule.type ? [optionType(valueType(rule)!)] : choices(rule)))
}

const childPath = (path: string, key: string) => /^[\w$-]+$/.test(key) ? (path ? `${path}.${key}` : key) : `${path}[${JSON.stringify(key)}]`

/** Check the evaluated settings and read environment references without traversing code objects. */
export const runtimeOptions = (input: unknown, env: Record<string, string | undefined>) => {
  const issues: ConfigIssue[] = []
  const ancestors = new Set<object>()

  const visit = (rule: RuntimeSchema, value: unknown, path: string, problems: ConfigIssue[], optional: boolean | 'environment' = false, readEnv = true): unknown => {
    const report = (message: string) => problems.push({ path, message })
    if (readEnv && path && environmentReference(value)) {
      const { $env, split, default: fallback } = record(definitions.EnvValue!, value, path, problems, false)
      if (typeof $env !== 'string' || (split !== undefined && typeof split !== 'string')) return
      const { value: resolved, fromEnv } = envValue({ $env, split, default: fallback }, env)
      if (numeric(rule)) {
        const parsed = fromEnv && typeof resolved === 'string' ? coerceNumber.safeParse(resolved) : undefined
        const checked: ConfigIssue[] = []
        const converted = visit(rule, parsed?.success ? parsed.data : resolved, path, checked, optional !== false, false)
        problems.push(...checked.map((issue) => ({ ...issue, message: `Environment variable ${JSON.stringify($env)}. ${issue.message}` })))
        return converted
      }
      return visit(rule, resolved, path, problems, optional !== false, false)
    }
    rule = definition(rule)
    if (optional === true && value === undefined) return
    if (rule.anyOf) return union(rule.anyOf.map(definition), value, path, problems, readEnv)
    if (!hasKind(rule, value) || (literals(rule).length && !literals(rule).includes(value))) {
      report(expected([rule]) + exampleOf(rule))
      return value
    }
    if (rule.format === 'time-zone' && typeof value === 'string' && !isSchedule('* * * * *', value)) {
      report('Choose a time zone such as "UTC" or "Europe/Amsterdam".')
    }
    if (typeof value === 'number') {
      const problem = numericProblem(rule, value)
      if (problem) report(problem)
    }
    // Unknown data in third-party options can still contain environment references.
    if (readEnv && Object.keys(rule).length === 0) {
      if (plainObject(value)) rule = { additionalProperties: {} }
      if (Array.isArray(value)) rule = { items: {} }
    }
    if (!rule.items && !rule.properties && rule.additionalProperties === undefined) return value
    if (!Array.isArray(value) && !plainObject(value)) {
      report('Expected an object with named settings.')
      return value
    }
    if (ancestors.has(value)) {
      report('A setting cannot contain itself.')
      return value
    }
    ancestors.add(value)
    const result = Array.isArray(value)
      ? list(rule.items!, value, path, problems, readEnv)
      : record(rule, value, path, problems, readEnv)
    ancestors.delete(value)
    return result
  }

  const list = (items: NonNullable<RuntimeSchema['items']>, value: unknown[], path: string, problems: ConfigIssue[], readEnv: boolean) => {
    if (Array.isArray(items) && value.length !== items.length) {
      problems.push({ path, message: `Expected a list of ${items.length} items.` })
    }
    return Array.from(value, (item, i) => {
      const rule = Array.isArray(items) ? items[i] : items
      return rule ? visit(rule, item, `${path}[${i}]`, problems, 'environment', readEnv) : item
    })
  }

  const record = (rule: RuntimeSchema, value: Record<string, unknown>, path: string, problems: ConfigIssue[], readEnv: boolean) => {
    const properties = rule.properties ?? {}
    const entries: [string, unknown][] = []
    for (const [key, item] of Object.entries(value)) {
      const at = childPath(path, key)
      const child = Object.hasOwn(properties, key) ? properties[key] : rule.additionalProperties
      if (child === false) {
        problems.push({ path: at, message: unknownOption('Protobase', suggestOption(key, Object.keys(properties))) })
      } else {
        const checked = typeof child === 'object' ? visit(child, item, at, problems, !rule.required?.includes(key), readEnv) : item
        if (checked !== undefined) entries.push([key, checked])
      }
    }
    for (const key of rule.required ?? []) {
      if (!Object.hasOwn(value, key)) {
        const property = definition(properties[key]!)
        const message = expected(property.anyOf?.map(definition) ?? [property])
        problems.push({ path: childPath(path, key), message: `Required. ${message}${exampleOf(rule)}` })
      }
    }
    return Object.fromEntries(entries)
  }

  const union = (rules: RuntimeSchema[], value: unknown, path: string, problems: ConfigIssue[], readEnv: boolean) => {
    let candidates = rules.filter((rule) => hasKind(rule, value) && (!literals(rule).length || literals(rule).includes(value)))
    if (!candidates.length) {
      problems.push({ path, message: expected(rules) })
      return value
    }
    // In a union of objects, a shared literal key identifies the applicable settings, e.g. a provider's kind.
    const literalErrors = new Map<string, string>()
    if (plainObject(value) && candidates.length > 1) {
      for (const key of Object.keys(candidates[0]!.properties ?? {})) {
        const allowed = candidates.map(({ properties }) => properties?.[key] ? literals(properties[key]) : [])
        if (allowed.some((values) => !values.length)) continue
        const at = childPath(path, key)
        const allowedChoices = [...new Set(allowed.flat())]
        // The selected variant reports errors in the original reference.
        const item = readEnv && environmentReference(value[key]) ? visit({ enum: allowedChoices }, value[key], at, []) : value[key]
        if (!allowed.some((values) => values.includes(item))) {
          if (!objectValue(item)) literalErrors.set(at, optionValues(allowedChoices))
          continue
        }
        candidates = candidates.filter((_, i) => allowed[i]!.includes(item))
      }
    }
    let best: { value: unknown; found: ConfigIssue[] } | undefined
    for (const rule of candidates) {
      const found: ConfigIssue[] = []
      const checked = visit(rule, value, path, found, false, readEnv)
      if (!found.length) return checked
      if (!best || found.length < best.found.length) best = { value: checked, found }
    }
    problems.push(...best!.found.map((issue) => ({
      ...issue, message: literalErrors.get(issue.path) ?? issue.message,
    })))
    return best!.value
  }

  const value = visit(schema, input, '', issues)
  if (plainObject(value)) delete value.$schema
  return { value, issues }
}
