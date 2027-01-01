import { isDeepStrictEqual } from 'node:util'
import type { AppModule, AppSettingRequirement, ModuleSettingValue } from '@protobase/config'
import { moduleKey } from './manifest'

type Needed = { enabled: true } | { value: ModuleSettingValue }
type Requirement = { module: string; path: string; needed: Needed }

export type AppSettingIssue = Requirement & {
  kind: 'app_setting'
  reason: string
  found: 'missing' | 'off' | 'different' | 'matches'
  conflicts?: Requirement[]
  steps: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)

const atPath = (setting: unknown, keys: string[]): unknown =>
  keys.reduce<unknown>((value, key) => isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined, setting)

const contains = (actual: unknown, expected: unknown): boolean => isRecord(expected)
  ? isRecord(actual) && Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && contains(actual[key], value))
  : isDeepStrictEqual(actual, expected)

const enabled = (value: unknown) => Boolean(typeof value === 'string' ? value.trim() : value)

const matchesSetting = (actual: unknown, value: ModuleSettingValue | undefined) =>
  value === undefined ? enabled(actual) : contains(actual, value)

const applies = (config: object, { when, unless }: AppSettingRequirement) =>
  (!when || matchesSetting(atPath(config, when.path.split('.')), when.value))
  && (!unless || !matchesSetting(atPath(config, unless.path.split('.')), unless.value))

const nestedSetting = (keys: string[], value: unknown): unknown =>
  keys.reduceRight<unknown>((child, key) => ({ [key]: child }), value)

// Each constraint is a partial object rooted at the config. Undefined marks a setting that must be enabled.
const compatible = (left: unknown, right: unknown): boolean => {
  if (left === undefined) return right === undefined || enabled(right)
  if (right === undefined) return enabled(left)
  if (isRecord(left) && isRecord(right)) {
    return Object.entries(left).every(([key, value]) => !Object.hasOwn(right, key) || compatible(value, right[key]))
  }
  return isDeepStrictEqual(left, right)
}

export const appSettingIssues = (
  modules: readonly AppModule[], config: object, releaseOf: (module: AppModule) => string | undefined,
): AppSettingIssue[] => {
  const declared = modules.flatMap((owner) => (owner.appSettings ?? []).filter((entry) => applies(config, entry)).map(({ path, value, reason, option, example }) => {
    const keys = path.split('.')
    const needed: Needed = value === undefined ? { enabled: true } : { value }
    const requirement: Requirement = { module: moduleKey(owner.manifest), path, needed }
    return { owner, requirement, keys, value, constraint: nestedSetting(keys, value), reason, option, example }
  }))
  return declared.flatMap((entry) => {
    const { owner, requirement, keys, value, reason, option, example, constraint } = entry
    const { module, path } = requirement
    const actual = atPath(config, keys)
    const matches = matchesSetting(actual, value)
    const conflicts = declared.filter((other) => other !== entry && !compatible(constraint, other.constraint))
      .map(({ requirement }) => requirement)
    if (matches && !conflicts.length) return []

    const found = matches ? 'matches' : actual === undefined ? 'missing' : enabled(actual) ? 'different' : 'off'
    const patch = value === undefined ? example : value
    return [{
      ...requirement,
      kind: 'app_setting',
      found,
      reason,
      ...(conflicts.length && { conflicts }),
      steps: [
        ...(conflicts.length ? [] : [patch === undefined
          ? `Enable ${path} in protobase.config.ts.`
          : `Add or update ${path} in protobase.config.ts with ${JSON.stringify(nestedSetting(keys, patch))}. Keep the other settings.`]),
        ...(option ? [`Set ${option} to false in the ${module} constructor in protobase.config.ts.`] : []),
        releaseOf(owner) ? `Run protobase module eject ${module}, then edit its requirement and the source that uses it.`
          : `Edit the requirement and the source that uses it in the local copy of ${module}.`,
      ],
    }]
  })
}

const needText = (needed: Needed) => 'value' in needed ? `to contain ${JSON.stringify(needed.value)}` : 'to be enabled'

export const appSettingIssueText = ({ module, path, needed, found, reason, conflicts }: AppSettingIssue) => {
  const status = found === 'different' ? 'set to a different value' : found === 'matches' ? 'matching value' : found
  const conflictText = conflicts?.map((other) =>
    `\n    Conflicting requirement from ${other.module} for ${other.path} ${needText(other.needed)}.`).join('') ?? ''
  return `${module} needs ${path} ${needText(needed)} (found ${status}). ${reason}${conflictText}`
}
