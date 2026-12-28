import { describeModuleOptions } from './module-options'
import { existingDefaultError } from './option-messages'

/** A public default that can be kept for one installation. */
export type ModuleSettingValue = string | number | boolean | null | ModuleSettingValue[] | { [key: string]: ModuleSettingValue }
export type ModuleSettings = Record<string, ModuleSettingValue>
export type ModuleSettingDefaults = Record<string, { default: ModuleSettingValue; existingDefault?: ModuleSettingValue }>

type OptionParser = {
  safeParse(input: unknown):
    | { success: true; data: unknown }
    | { success: false; error: { issues: Parameters<typeof describeModuleOptions>[2] } }
}

const isSettingValue = (value: unknown, seen = new Set<object>()): value is ModuleSettingValue => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || seen.has(value)) return false
  const array = Array.isArray(value)
  if (!array && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false
  seen.add(value)
  const valid = (array ? [...value] : Object.values(value)).every((child) => isSettingValue(child, seen))
  seen.delete(value)
  return valid
}

const sameSettingValue = (left: ModuleSettingValue, right: ModuleSettingValue): boolean => {
  if (Object.is(left, right)) return true
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) !== Array.isArray(right)) return false
  const entries = Object.entries(left)
  const other = right as Record<string, ModuleSettingValue>
  return entries.length === Object.keys(other).length
    && entries.every(([key, value]) => Object.hasOwn(other, key) && sameSettingValue(value, other[key]!))
}

/** Use in a module's release tests with the manifest of its previous release. */
export const checkModuleSettings = (
  previous: { keptOptions?: ModuleSettingDefaults },
  current: { package: string; id: string; keptOptions?: ModuleSettingDefaults },
) => {
  for (const [option, defaults] of Object.entries(current.keptOptions ?? {})) {
    if (!Object.hasOwn(previous.keptOptions ?? {}, option) && defaults.existingDefault === undefined) {
      throw new Error(existingDefaultError(`${current.package}/${current.id}`, option))
    }
  }
}

export const keptOptionDefaults = (
  key: string, shape: Record<string, OptionParser> | undefined,
  declarations: Record<string, { existingDefault?: ModuleSettingValue } | undefined>,
): ModuleSettingDefaults => Object.fromEntries(Object.entries(declarations).flatMap(([name, declaration]) => {
  if (!declaration) return []
  const { existingDefault } = declaration
  const field = Object.hasOwn(shape ?? {}, name) ? shape![name] : undefined
  const parsed = field?.safeParse(undefined)
  if (!field || !parsed?.success || !isSettingValue(parsed.data)) {
    throw new Error(`Module ${key} kept option "${name}" needs a public JSON default declared in its object schema.`)
  }
  const roundTrip = field.safeParse(JSON.parse(JSON.stringify(parsed.data)))
  if (!roundTrip.success) throw new Error(`Module ${key} kept option "${name}" has a default outside its schema.`)
  if (!isSettingValue(roundTrip.data) || !sameSettingValue(parsed.data, roundTrip.data)) {
    throw new Error(`Module ${key} kept option "${name}" must preserve its default when parsed again.`)
  }
  if (existingDefault !== undefined && (!isSettingValue(existingDefault) || !field.safeParse(existingDefault).success)) {
    throw new Error(`Module ${key} kept option "${name}" has an invalid existingDefault.`)
  }
  return [[name, { default: parsed.data, ...(existingDefault !== undefined && { existingDefault }) }]]
}))

export const recordedOptionIssue = (
  shape: Record<string, OptionParser> | undefined, options: Record<string, unknown>, name: string, value: unknown,
) => {
  if (!isSettingValue(value)) return 'Expected a public JSON setting.'
  const parsed = shape?.[name]?.safeParse(value)
  if (parsed?.success) return
  return parsed
    ? describeModuleOptions(options, [], parsed.error.issues.map((issue) => ({ ...issue, path: [name, ...issue.path] })))
      .map(({ message }) => message).join(' ')
    : 'This option is no longer declared.'
}
