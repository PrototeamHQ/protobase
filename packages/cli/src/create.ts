import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ProtobaseConfig } from '@protobase/config'
import { configModules } from './config/project-modules'
import { migrationsDir } from './migration/migrate-project'
import { authTarget } from './migration/snapshot/auth-target'
import { recordMigration } from './migration/snapshot/run-migration'
import { snapshotFile } from './migration/snapshot/snapshot-file'
import { configName } from './modules/command-config'
import { configEditor } from './modules/config-editor'
import { planAddition, type ModuleRequest } from './modules/edit-config'
import { pendingModuleSteps, recordModuleSteps, recordModuleVersions } from './modules/migrations'
import { protobaseVersion } from './version/version'

export type { ModuleRequest }
export type AppSettings = Omit<ProtobaseConfig, 'modules' | 'resources' | 'auth'> & { auth?: Exclude<ProtobaseConfig['auth'], false> }

const index = `import { userMenu } from '@protobase/schema'
export { usersPage } from '@protobase/layout'

export const accountMenu = userMenu((menu) => [menu.page('accounts', { label: 'Users', icon: 'users' })])
`

const initial = (settings: AppSettings) => {
  const values = {
    authenticate: { tenant: 1 },
    mcpEndpoint: { writes: true },
    ...settings,
    auth: { roles: ['admin'], signInDevices: true, mcp: true, ...settings.auth },
  }
  const lines = Object.entries(values).map(([name, value]) => {
    if (!/^[a-zA-Z]\w*$/.test(name) || name === 'modules' || name === 'resources') throw new Error(`Invalid app setting: ${name}`)
    return `  ${name}: ${JSON.stringify(value)},`
  })
  return `import { defineConfig } from '@protobase/config'

export default defineConfig({
${lines.join('\n')}
  resources: 'none',
  modules: [],
})
`
}

/** Generate the config and its first migration record in an isolated staging folder with the app's packages. */
export const appConfigFiles = async (
  modules: readonly ModuleRequest[], settings: AppSettings, packages: ReadonlySet<string>, packagesDir?: string,
) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-generate-'))
  try {
    if (packagesDir && modules.length) await symlink(path.resolve(packagesDir, 'node_modules'), path.join(dir, 'node_modules'), 'junction')
    const editor = configEditor(configName, initial(settings))
    const validate = await planAddition(dir, modules, { editor, safe: true, selected: [] }, packages)
    return await recordApp(dir, validate)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const recordApp = async (projectDir: string, validate: Awaited<ReturnType<typeof planAddition>>) => {
  await mkdir(path.join(projectDir, 'config'))
  await writeFile(path.join(projectDir, 'config/index.ts'), index, { flag: 'wx' })
  const { config, text } = await validate({})
  const dir = path.join(projectDir, migrationsDir)
  const steps = await pendingModuleSteps(dir, config.appModules)
  // The initial snapshot has no predecessor. Its identity depends only on the release and the config.
  const hash = createHash('sha256').update(protobaseVersion).update('\n').update(text).digest('hex')
  const newId = () => `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
  await recordMigration({
    projectDir, dir, auth: await authTarget(config), modules: await configModules(config, {}),
    database: undefined, protobaseVersion, newId,
  })
  const files = await recordModuleSteps(projectDir, dir, steps)
  await recordModuleVersions(projectDir, dir, config.moduleSelections ?? [], newId)
  const result = new Map([[configName, text], ['config/index.ts', index], [snapshotFile, await readFile(path.join(projectDir, snapshotFile), 'utf8')]])
  for (const file of files) result.set(`${migrationsDir}/${path.basename(file)}`, await readFile(file, 'utf8'))
  return result
}
