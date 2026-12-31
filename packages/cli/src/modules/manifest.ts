import type { AppModule, ModuleManifest } from '@protobase/config'
import semver from 'semver'
import { z } from 'zod'

export const moduleEntry = 'module.ts'
export const manifestKey = 'protobaseModule'
export const moduleId = /^[a-z0-9][a-z0-9_-]*$/
export const packageSpecifier = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/

const manifestSchema = z.object({
  id: z.string().regex(moduleId),
  package: z.string().regex(packageSpecifier),
  description: z.string().trim().min(1).optional(),
  export: z.string().regex(/^[A-Za-z_$][\w$]*$/),
  version: z.string().refine((value) => semver.valid(value) !== null, 'Expected a semantic version'),
  protobase: z.string().refine((value) => value.trim() !== '' && semver.validRange(value) !== null, 'Expected a semantic version range'),
  options: z.record(z.string(), z.unknown()),
  keptOptions: z.record(z.string(), z.object({ default: z.json(), existingDefault: z.json().optional() })).optional(),
  links: z.array(z.object({ with: z.string().min(1), link: z.string().min(1), group: z.string().min(1) })).optional(),
  requirements: z.array(z.object({
    module: z.string().regex(moduleId),
    package: z.string().regex(packageSpecifier),
    range: z.string().refine((value) => value.trim() !== '' && semver.validRange(value) !== null, 'Expected a semantic version range'),
    reason: z.string().trim().min(1),
    resourceOption: z.string().min(1).optional(),
  })).optional(),
})

export const readManifest = (value: unknown, source: string): ModuleManifest => {
  const parsed = manifestSchema.safeParse(value)
  if (!parsed.success) throw new Error(`${source} has an invalid module manifest: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(', ')}`)
  return value as ModuleManifest
}

/** A module's identity is stable across package releases and ejection. */
export const moduleKey = ({ package: pkg, id }: Pick<ModuleManifest, 'package' | 'id'>) => `${pkg}/${id}`

export const moduleLabel = ({ manifest }: AppModule) => `module "${moduleKey(manifest)}"`
