import type { AppModule } from '@protobase/config'
import semver from 'semver'
import { appSettingIssues, appSettingIssueText, type AppSettingIssue } from './app-settings'
import { additionError } from './add-errors'
import { ModuleOptionsError } from './selection'
import { moduleKey, readManifest } from './manifest'

export type ModuleIssue = {
  kind: 'module'
  module: string
  dependency: string
  range: string
  path: string
  needed: string
  found?: string
  reason: string
  steps: string[]
}

export class ModuleRequirementsError extends Error {
  constructor(readonly issues: Array<ModuleIssue | AppSettingIssue>) {
    super(`Module requirements are not met:\n${issues.map((issue) => {
      const { module, found, reason, steps } = issue
      const message = issue.kind === 'app_setting' ? appSettingIssueText(issue)
        : `${module} needs ${issue.dependency} ${issue.range} (${found ? `found ${found}` : 'missing'}): ${reason}`
      return `  ${message}\n${steps.map((step) => `    ${step}`).join('\n')}`
    }).join('\n')}`)
  }
}

export const orderModules = (
  modules: readonly AppModule[], version: string, resources: ReadonlyMap<string, string>, releaseOf: (module: AppModule) => string | undefined,
  { allowUnmetDependencies = false, appSettings }: { allowUnmetDependencies?: boolean; appSettings?: () => object } = {},
) => {
  const byId = new Map<string, AppModule>()
  for (const module of modules) {
    const manifest = readManifest(module?.manifest, 'Module selection')
    const key = moduleKey(manifest)
    const first = byId.get(key)
    if (first) throw new Error(`Module "${key}" is selected twice: ${first.entry} and ${module.entry}; select it once`)
    byId.set(key, module)
  }
  const issues: Array<ModuleIssue | AppSettingIssue> = []
  const report = (issue: Omit<ModuleIssue, 'kind' | 'path' | 'needed'>) =>
    issues.push({ kind: 'module', path: issue.dependency, needed: issue.range, ...issue })
  const dependencies = new Map<string, string[]>()
  const satisfies = (found: string, range: string) => semver.satisfies(found, range, { includePrerelease: true })
  for (const { manifest, options } of modules) {
    const { protobase, requirements = [] } = manifest
    const id = moduleKey(manifest)
    const needed: string[] = []
    dependencies.set(id, needed)
    if (!satisfies(version, protobase)) report({
      module: id, dependency: 'Protobase', range: protobase, found: version, reason: 'Version supported by the module',
      steps: [`Use a Protobase version in ${protobase} or select a compatible version of ${id}.`],
    })
    for (const requirement of requirements) {
      const { module: name, package: pkg, range, reason, resourceOption } = requirement
      const key = moduleKey({ package: pkg, id: name })
      const binding = resourceOption && Object.entries(options).find(([key]) => key === resourceOption)?.[1]
      // An explicit binding wins over another module's default, including when the binding has a typo.
      const boundTo = typeof binding === 'string' ? resources.get(binding) : undefined
      if (boundTo !== undefined && boundTo !== id) {
        if (boundTo) needed.push(boundTo)
        continue
      }
      const dependency = byId.get(key)
      const found = dependency?.manifest.version
      const release = releaseOf(byId.get(id)!)
      const sameRelease = release !== undefined && dependency !== undefined && release === releaseOf(dependency)
      if (binding === undefined && found && (sameRelease || satisfies(found, range))) {
        needed.push(key)
        continue
      }
      if (allowUnmetDependencies) continue
      report({
        module: id, dependency: key, range, ...(found && { found: `${found}${releaseOf(dependency!) ? '' : ' (local copy)'}` }),
        reason: binding === undefined ? reason : `${reason}. The binding ${JSON.stringify(binding)} must name a resource outside ${id}.`,
        steps: [
          found ? `Select an installation of ${key} in range ${range}.`
            : release && manifest.package === pkg ? `Run protobase module add ${key}.`
              : `Install ${pkg}@${range} if needed, then run protobase module add ${key}.`,
          ...(resourceOption ? [`Set ${resourceOption} in the ${id} constructor to the name of a resource over an existing table, or omit it to use ${name}.`] : []),
          release ? `Run protobase module eject ${id}, then edit its requirement and the source that uses it.`
            : `Edit the requirement and the source that uses it in the local copy of ${id}.`,
        ],
      })
    }
  }
  if (!allowUnmetDependencies && modules.some(({ appSettings }) => appSettings?.length)) {
    issues.push(...appSettingIssues(modules, appSettings?.() ?? {}, releaseOf))
  }
  // An addition checks every resolved constructor, including requirements of its valid siblings.
  const options = modules.flatMap(({ manifest, invalidOptions }) =>
    (invalidOptions ?? []).map((issue) => ({ ...issue, module: moduleKey(manifest) })))
  if (options.length || issues.length) throw additionError([
    ...(options.length ? [new ModuleOptionsError(options)] : []),
    ...(issues.length ? [new ModuleRequirementsError(issues)] : []),
  ])

  const visiting = new Set<string>()
  const ordered = new Set<AppModule>()
  const visit = (module: AppModule) => {
    if (ordered.has(module)) return
    const id = moduleKey(module.manifest)
    if (visiting.has(id)) return
    visiting.add(id)
    for (const dependency of dependencies.get(id)!) visit(byId.get(dependency)!)
    visiting.delete(id)
    ordered.add(module)
  }
  modules.forEach(visit)
  return [...ordered]
}
