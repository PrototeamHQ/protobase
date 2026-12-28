import { existsSync } from 'node:fs'
import { lstat, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { Node, SyntaxKind } from 'ts-morph'
import type { AppModule, ModuleManifest } from '@protobase/config'
import { configFileOf } from '../config/read-config'
import { errorMessage } from '../error-message'
import { importProjectFiles } from '../project/import-project-file'
import { catalog, localManifest, selectModule } from './catalog'
import { configName, importPath, initialConfig, readSelection, replaceConfig, validateConfig, withConfigEdit } from './command-config'
import { configEditor } from './config-editor'
import { withModuleCopy } from './copy-source'
import { moduleEntry, moduleKey } from './manifest'
import type { Selection } from './selection'
import { installedModule, moduleFolder } from './source'

export type EditAction = 'add' | 'configure' | 'eject' | 'remove'
export const isLocalTarget = (target: string) => target.startsWith('./') || target.startsWith('../') || path.isAbsolute(target)

const parseOptions = (options?: string): Record<string, unknown> | undefined => {
  if (options === undefined) return
  const parsed = JSON.parse(options) as unknown
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('--options must be a JSON object')
  return parsed as Record<string, unknown>
}

const openEditor = async (dir: string) => {
  const existing = configFileOf(dir)
  const file = path.join(dir, configName)
  const before = existing === file ? await readFile(file, 'utf8') : undefined
  const editor = configEditor(file, before ?? initialConfig)
  const selected = await readSelection(dir, { file: existing })
  const safe = !existing || (existing === file && !(await lstat(file)).isSymbolicLink())
  return { file, before, editor, selected, safe }
}

const addTarget = async (dir: string, target: string) => {
  if (isLocalTarget(target)) {
    const folder = path.resolve(dir, target)
    return { manifest: await localManifest(dir, target), specifier: importPath(dir, path.join(folder, 'module')) }
  }
  const { entries, specifier } = await catalog(dir, target)
  return { manifest: entries.length === 1 ? entries[0]! : selectModule(entries, target, moduleKey), specifier }
}

const selectionKey = ({ module }: Selection) => moduleKey(module.manifest)

const manualEdit = (action: EditAction, key: string, lines: string) => new Error(`Edit ${configName} to ${action} ${key}.\n${lines}`)

const configuredOptions = (module: AppModule) => module.configuredOptions ?? module.options

/** Inferred options can contain environment values even when the config itself contains only a group switch. */
const serializeEjectionOptions = (options: object, refuse: (option?: string) => never) => {
  const environment = new Set(Object.values(process.env).flatMap((value) => value ? [value, value.trim()].filter(Boolean) : []))
  let option: string | undefined
  return JSON.stringify(options, function (key, value: unknown) {
    if (this === options) option = key
    // The replacer sees the keys and values that would actually be written, including the result of toJSON.
    if (environment.has(key) || (typeof value === 'string' && environment.has(value))) {
      refuse(option && !environment.has(option) ? option : undefined)
    }
    return value
  })
}

const sameModule = (old: AppModule, candidate: AppModule) =>
  old.entry === candidate.entry && old.manifest.version === candidate.manifest.version && isDeepStrictEqual(configuredOptions(old), configuredOptions(candidate))
    && isDeepStrictEqual(old.invalidOptions, candidate.invalidOptions)

export const addModules = async (dir: string, targets: string[], input?: string) => {
  const options = parseOptions(input)
  if (options && targets.length !== 1) throw new Error('Use --options with one module at a time, or set each module’s options in protobase.config.ts')
  const { file, before, editor, selected, safe } = await openEditor(dir)
  const resolved = await Promise.allSettled(targets.map((target) => addTarget(dir, target)))
  const errors = resolved.flatMap((result) => result.status === 'rejected' ? [result.reason] : [])
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new Error(`Cannot add modules:\n${errors.map((error) => `  ${errorMessage(error)}`).join('\n')}`)
  const additions = resolved.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
  const keys = additions.map(({ manifest }) => moduleKey(manifest))
  if (new Set(keys).size !== keys.length) throw new Error('Each module to add must appear once')
  const active = new Set(selected.map(selectionKey))
  const duplicate = keys.find((key) => active.has(key))
  if (duplicate) throw new Error(`${duplicate} is already enabled. Run protobase module configure ${duplicate} to change its options.`)
  const imports = additions.map(({ manifest, specifier }) => ({
    alias: editor.freshAlias(manifest.id), exported: manifest.export, specifier,
  }))
  const calls = imports.map(({ alias }) => `${alias}(${options === undefined ? '' : JSON.stringify(options)})`)
  const manual = () => manualEdit('add', keys.join(', '), `${imports.map(editor.textImport).join('\n')}\nAdd ${calls.join(', ')} to the modules array.`)
  if (!safe || !editor.config) throw manual()
  if (editor.array) editor.array.addElements(calls)
  else editor.config.addPropertyAssignment({ name: 'modules', initializer: `[${calls.join(', ')}]` })
  for (const entry of imports) editor.insertImport(entry)
  const text = editor.source.getFullText()
  await withConfigEdit(dir, file, before, async () => {
    const config = await validateConfig(dir, text)
    const updated = new Map((config.appModules ?? []).map((module) => [moduleKey(module.manifest), module]))
    if (updated.size !== active.size + keys.length || keys.some((key) => !updated.has(key))
      || selected.some(({ module }) => !updated.has(moduleKey(module.manifest)) || !sameModule(module, updated.get(moduleKey(module.manifest))!))) throw manual()
    await replaceConfig(dir, file, before, text)
  })
  return { action: 'add' as const, modules: keys, ...(keys.length === 1 && { module: keys[0] }) }
}

const desiredOptions = async (dir: string, module: AppModule, options: object) => {
  const [exported] = await importProjectFiles([path.join(moduleFolder(module), moduleEntry)], dir, undefined, { readOnly: true })
  const { manifest } = module
  const constructor = exported?.[manifest.export]
  if (typeof constructor !== 'function') return
  return configuredOptions(constructor(options) as AppModule)
}

type EditResult = { action: Exclude<EditAction, 'add'>; module: string; source?: string; version?: string }

export const editModule = async (dir: string, action: EditResult['action'], target: string, input?: string): Promise<EditResult> => {
  const { file, before, editor, selected, safe } = await openEditor(dir)
  const { module, places } = selectModule(selected, target, selectionKey)
  const manifest: ModuleManifest = module.manifest
  const key = moduleKey(manifest)
  const from = moduleFolder(module)
  const destination = path.join(dir, 'modules', manifest.package, manifest.id)
  const entry = { alias: editor.freshAlias(manifest.id), exported: manifest.export, specifier: importPath(dir, path.join(destination, 'module')) }
  const options = parseOptions(input)
  if (action === 'configure' && !options) throw new Error('Pass --options with the complete JSON options object')
  const packageRoot = action === 'eject' ? installedModule(dir, module) : undefined
  if (action === 'eject' && !packageRoot) throw new Error(`${key} is already local`)
  const match = places.length === 1 ? /modules\[(\d+)\](?:\[(\d+)\])?$/.exec(places[0]!) : null
  const grouped = match?.[2] !== undefined
  const element = match ? editor.array?.getElements()[Number(match[1])] : undefined
  const constructor = element?.asKind(SyntaxKind.CallExpression)
  const arg = constructor?.getArguments()[0]
  const prop = grouped && arg && Node.isObjectLiteralExpression(arg) ? arg.getProperty(manifest.id)?.asKind(SyntaxKind.PropertyAssignment) : undefined
  const value = prop?.getInitializer()
  const valueCall = value?.asKind(SyntaxKind.CallExpression)
  const originalOptions = configuredOptions(module)
  const copyInstructions = () => `Copy ${from} to ${destination}.\n${editor.textImport(entry)}`
  const serializeOptions = () => action === 'eject' && Object.keys(originalOptions).length
    ? serializeEjectionOptions(originalOptions, (option) => {
      const field = option ? `option ${JSON.stringify(option)}` : 'the environment-backed option'
      throw manualEdit(action, key, `${copyInstructions()}\nReplace the module call or the group option with the local constructor. Read ${field} from the environment in that call.`)
    })
    : undefined
  let sourceArg = arg?.getText()
  if (grouped) {
    if (valueCall) sourceArg = valueCall.getArguments()[0]?.getText()
    else if (value?.getKind() === SyntaxKind.TrueKeyword) sourceArg = serializeOptions()
    else sourceArg = value?.getText()
  }
  const call = `${entry.alias}(${sourceArg ?? (!constructor ? serializeOptions() : undefined) ?? ''})`
  const removeSelection = grouped
    ? `Turn off ${key} in ${constructor?.getExpression().getText() ?? 'the group'}, or replace the group with the individual module calls you want to keep.`
    : `Remove ${constructor?.getText() ?? `the call selecting ${key}`} from modules, or turn off its option in the group.`
  const manual = (removed: string[] = []) => manualEdit(action, key, action === 'remove'
    ? removeSelection + (removed.length ? `\nModules the proposed edit would disable: ${removed.join(', ')}.` : '')
    : action === 'configure'
      ? `Pass ${JSON.stringify(options)} to the constructor for ${key}.`
      : `${copyInstructions()}\nReplace the module call or the group option value that selects it with ${call}.`)
  if (!safe || !constructor || !Node.isIdentifier(constructor.getExpression()) || constructor.getArguments().length > 1 || !editor.array || (grouped && !value)) throw manual()
  const replacedCall = prop ? valueCall : constructor
  const cleanup = action !== 'configure' && replacedCall ? editor.forgetImport(replacedCall) : undefined
  if (prop) {
    if (action === 'remove') prop.remove()
    else if (action === 'configure' && valueCall) {
      if (valueCall.getArguments().length > 1) throw manual()
      const currentArg = valueCall.getArguments()[0]
      if (currentArg) currentArg.replaceWithText(JSON.stringify(options))
      else valueCall.addArgument(JSON.stringify(options))
    } else prop.setInitializer(action === 'eject' ? call : JSON.stringify(options))
  } else {
    if (action === 'remove') editor.array.removeElement(element!)
    if (action === 'configure') {
      if (arg) arg.replaceWithText(JSON.stringify(options))
      else constructor.addArgument(JSON.stringify(options))
    }
    if (action === 'eject') constructor.replaceWithText(`${entry.alias}(${sourceArg ?? ''})`)
  }
  cleanup?.()
  if (action === 'eject') editor.insertImport(entry)
  const text = editor.source.getFullText()

  const checkSelection = async (after: Selection[]) => {
    const updated = new Map(after.map((choice) => [selectionKey(choice), choice.module]))
    const replacement = updated.get(key)
    if (action === 'remove') {
      const removed = selected.map(selectionKey).filter((id) => !updated.has(id))
      if (removed.some((id) => id !== key)) throw manual(removed)
    }
    if (action === 'remove' ? replacement : !replacement) throw manual()
    const old = new Set(selected.map(selectionKey))
    if (after.some((entry) => !old.has(selectionKey(entry)))) throw manual()
    for (const original of selected) {
      const id = selectionKey(original)
      if (id === key) continue
      const next = updated.get(id)
      if (!next || !sameModule(original.module, next)) throw manual()
    }
    if (action === 'configure' && (replacement!.entry !== module.entry
      || !isDeepStrictEqual(configuredOptions(replacement!), await desiredOptions(dir, module, options!)))) throw manual()
    if (action === 'eject' && (await realpath(moduleFolder(replacement!)) !== await realpath(destination)
      || replacement!.manifest.version !== manifest.version || !isDeepStrictEqual(configuredOptions(module), configuredOptions(replacement!))
      || !isDeepStrictEqual(module.invalidOptions, replacement!.invalidOptions))) throw manual()
  }

  if (action !== 'eject') {
    await withConfigEdit(dir, file, before, async () => {
      if (action === 'remove') await checkSelection(await readSelection(dir, { file, configText: text }))
      const config = await validateConfig(dir, text)
      await checkSelection(config.moduleSelections ?? [])
      await replaceConfig(dir, file, before, text)
    })
    return { action, module: key }
  }
  if (existsSync(destination)) throw new Error(`${destination} already exists. Import that copy or move it before ejecting again.`)
  const standalone = await realpath(from) === packageRoot
  return withConfigEdit(dir, file, before, () => withModuleCopy(dir, from, destination, standalone, async () => {
    const config = await validateConfig(dir, text, true)
    await checkSelection(config.moduleSelections ?? [])
    await replaceConfig(dir, file, before, text)
    return { action, module: key, source: path.relative(dir, destination), version: manifest.version }
  }))
}
