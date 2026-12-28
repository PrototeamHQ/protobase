import { loadNearestEnvFile } from '../dev/env'
import { catalog, installedCatalog, localManifest } from './catalog'
import { readSelection } from './command-config'
import { addModules, editModule, isLocalTarget, type EditAction } from './edit-config'
import { moduleKey } from './manifest'
import { installedModule, moduleFolder } from './source'

type ModuleAction = EditAction | 'list' | 'options' | 'manifest'

const listModules = async (dir: string) => {
  const [selected, installed] = await Promise.all([readSelection(dir, { useInstalledSettings: true }), installedCatalog(dir)])
  const active = selected.map(({ module, places }) => ({
    id: module.manifest.id, package: module.manifest.package, module: moduleKey(module.manifest), version: module.manifest.version,
    enabled: true, options: module.options, places, source: moduleFolder(module), installed: Boolean(installedModule(dir, module)),
    ...(module.invalidOptions && { invalidOptions: module.invalidOptions }),
  }))
  const enabled = new Set(active.map(({ module }) => module))
  const inactive = installed.filter((manifest) => !enabled.has(moduleKey(manifest))).map((manifest) => ({
    id: manifest.id, package: manifest.package, module: moduleKey(manifest), version: manifest.version,
    enabled: false, places: [], installed: true,
  }))
  return [...active, ...inactive]
}

export const runModuleCommand = async (action: ModuleAction, targets: string[], options: { json?: boolean; options?: string; export?: string }) => {
  const dir = process.cwd()
  const send = (value: unknown, message: string) => process.stdout.write(`${options.json ? JSON.stringify(value) : message}\n`)
  const target = targets[0]!
  const packageOptions = action === 'options' && !isLocalTarget(target)
  // Registry lookups use the caller's environment. Local constructors may need the app's .env.
  if (!packageOptions) loadNearestEnvFile(dir)
  if (action === 'list') {
    const result = await listModules(dir)
    const lines = result.flatMap((entry) => [
      `${entry.module} ${entry.version}${entry.installed ? '' : ' (local)'} · ${entry.enabled ? entry.places.join(', ') : 'disabled'}`,
      ...('invalidOptions' in entry ? (entry.invalidOptions ?? []).map(({ message }) => `  ${message}`) : []),
    ])
    send(result, lines.join('\n') || 'No modules installed or selected')
    return
  }
  if (action === 'options') {
    const result = packageOptions ? (await catalog(dir, target, true)).entries : [await localManifest(dir, target)]
    send(result, JSON.stringify(result, null, 2))
    return
  }
  if (action === 'manifest') {
    process.stdout.write(`${JSON.stringify(await localManifest(dir, target, options.export))}\n`)
    return
  }
  if (action === 'add') {
    const result = await addModules(dir, targets, options.options)
    send(result, `Added ${result.modules.join(', ')}`)
    return
  }
  const result = await editModule(dir, action, target, options.options)
  const verb = { eject: 'Ejected', remove: 'Disabled', configure: 'Configured' }[action]
  send(result, `${verb} ${result.module}${result.source ? ` into ${result.source}` : ''}`)
}
