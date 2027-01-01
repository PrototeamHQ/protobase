import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { Command } from 'commander'
import { resolveConnectionUrl } from '../db/connection-url'
import { loadNearestEnvFile } from '../dev/env'
import { protobaseVersion } from '../version/version'

const out = (text: string) => process.stdout.write(text)

const collect = (value: string, previous: string[]) => [...previous, value]

// The folder options every `migration` command takes, and the config's auth store they compare.
type FolderOptions = { dir: string; extend: string[] }

const loadAuthTarget = async (opts: FolderOptions, { fresh = false, readOnly = false } = {}) => {
  const [{ loadMigrationConfig }, { authTarget }, { resolveExtensions }] = await Promise.all([import('./load-project'), import('./snapshot/auth-target'), import('../project/extensions')])
  const config = await loadMigrationConfig(process.cwd(), resolveExtensions(opts.extend), { fresh, readOnly })
  return { config, auth: await authTarget(config) }
}

const folderOptions = (command: Command) =>
  command
    .option('--json', 'report command errors as JSON')
    .option('--dir <dir>', 'migrations folder', 'db/migrations')
    .option('--extend <dir>', "merge the protobase.config.ts in this folder before the project's, as dev and build do, repeatable", collect, [])

export const registerMigration = (program: Command) => {
  program
    .command('migrate')
    .description("Apply the project's db/migrations/*.sql not applied yet, and the framework's own steps protobase.snapshot.json records, as the runtime's migrate applies a bundle's")
    .argument('[connection]', 'connection string (default: DATABASE_URL from the environment or .env)')
    .option('--env <variable>', 'read the connection string from this environment variable')
    .option('--json', 'report command errors as JSON')
    .option('--plan', "print each migration not applied yet with its SQL, and apply nothing")
    .option('--force', 'turn a sign-in module on again even while the tables it kept off hold rows, which come back into use')
    .option('--extend <dir>', "merge the protobase.config.ts in this folder before the project's, as `migration --extend` did, repeatable", collect, [])
    .action(async (connection: string | undefined, opts) => {
      loadNearestEnvFile(process.cwd())
      const [{ migrateProject }, { resolveExtensions }] = await Promise.all([import('./migrate-project'), import('../project/extensions')])
      await migrateProject(process.cwd(), () => resolveConnectionUrl(connection, opts.env), out, { plan: Boolean(opts.plan), force: Boolean(opts.force), extensions: resolveExtensions(opts.extend) })
    })

  const migration = folderOptions(
    program
      .command('migration')
      .description("Rewrite protobase.snapshot.json to the framework's schema the config and this version of Protobase need, which `migrate` applies, and write the app's own part of it, such as the definitions of user tables its code owns now, as the project's next numbered SQL migration")
      .option('--custom <name>', 'write an empty numbered migration to fill by hand; with --record-config, make the snapshot end at it')
      .option('--record-config', "with --custom: record the config's auth store names in the snapshot, which the file makes the store match")
      .option('--after', 'with --custom: write an empty .after.sql beside it too, for statements that cannot run in a transaction, such as create index concurrently')
      .option('--forget-module <package/module-id>', 'with --custom: clear the initialization record of a disabled app module whose tables this SQL drops', collect, [])
      .option('--off <choice>', 'what becomes of the tables of a sign-in module the config turns off, without asking: keep, archive or delete')
      .option('--force', 'write the migration that turns a kept sign-in module on again even while its tables hold rows'),
  ).action(async (opts: FolderOptions & { custom?: string; recordConfig?: boolean; after?: boolean; off?: string; force?: boolean; forgetModule: string[] }) => {
    if (opts.recordConfig && !opts.custom) throw new Error('--record-config goes with --custom <name>')
    if (opts.forgetModule.length && !opts.custom) throw new Error('--forget-module goes with --custom <name>')
    if (opts.after && !opts.custom) throw new Error('--after goes with --custom <name>')
    const sqlOnly = Boolean(opts.custom && !opts.recordConfig && opts.forgetModule.length === 0)
    const generate = async () => {
      const { config, auth } = await loadAuthTarget(opts, { fresh: true, readOnly: sqlOnly })
      const dir = path.resolve(opts.dir)
      if (opts.custom) {
        const [{ writeCustomMigration }, { readSnapshot }, { moduleKey }, { moduleHistory, unfinishedForget }] = await Promise.all([
          import('./snapshot/custom'), import('./snapshot/snapshot-file'), import('../modules/manifest'), import('../modules/migration-history'),
        ])
        const keys = [...new Set(opts.forgetModule)]
        const history = keys.length ? await moduleHistory(dir) : undefined
        const previous = keys.length ? await readSnapshot(process.cwd()) : undefined
        for (const key of keys) {
          if (config.appModules?.some(({ manifest }) => moduleKey(manifest) === key)) throw new Error(`Disable ${key} before writing the migration that drops its tables`)
          const forget = history?.forgotten.get(key)
          const initialized = history?.versions.has(key) || (previous?.decisions.appModules?.[key]
            && previous.decisions.appModules[key].installation === forget?.id)
          if (initialized) continue
          if (forget && previous?.decisions.appModules?.[key]) {
            throw new Error(unfinishedForget(forget.file, key))
          }
          if (forget) throw new Error(`Module ${key} already has a drop migration in ${forget.file}`)
          throw new Error(`No initialized module ${key} is recorded`)
        }
        const file = await writeCustomMigration({ projectDir: process.cwd(), dir, name: opts.custom, recordConfig: Boolean(opts.recordConfig), after: Boolean(opts.after), auth, protobaseVersion, newId: randomUUID, forget: keys })
        out(`wrote ${path.relative(process.cwd(), file)}${opts.after ? ', its .after.sql' : ''}${opts.recordConfig ? ' and protobase.snapshot.json' : ''}: write its statements\n`)
        return
      }
      const url = process.env.DATABASE_URL
      const [databaseProject, { configModules }, { schemaModules }, { migrationParts }, { recordMigration }, { migrationSummary }, { offChoice }, { trialContractions }, prompts] = await Promise.all([
        url ? import('./migration-project') : undefined,
        import('../config/project-modules'),
        import('@protobase/server/internal/migrations'),
        import('./parts'),
        import('./snapshot/run-migration'),
        import('./summary'),
        import('./snapshot/off-choice'),
        import('./older-code/trial'),
        import('./snapshot/terminal-prompts'),
      ])
      const { pendingModuleSteps, recordModuleSteps, recordModuleVersions, requireFinishedModuleForgets } = await import('../modules/migrations')
      await requireFinishedModuleForgets(process.cwd(), dir)
      const moduleSteps = await pendingModuleSteps(dir, config.appModules)
      const off = offChoice(opts.off)
      const project = databaseProject && await databaseProject.migrationProject(config, url)
      try {
        const asks = process.stdin.isTTY ? prompts.terminalPrompts() : undefined
        const database = project && url ? { url, parts: migrationParts(project), contractions: (sections: Parameters<typeof trialContractions>[1], dropped: readonly string[]) => trialContractions(url, sections, dropped), readModule: (id: keyof typeof schemaModules, input: Parameters<(typeof schemaModules)[typeof id]['read']>[1]) => schemaModules[id].read(project.db, input) } : undefined
        const modules = project ? project.modules : await configModules(config)
        const written = await recordMigration({ projectDir: process.cwd(), dir, auth, modules, database, protobaseVersion, newId: randomUUID, ...(off && { off }), force: Boolean(opts.force), ...asks?.prompts }).finally(() => asks?.close())
        out(migrationSummary(written, process.cwd(), { hasAuth: Boolean(auth), compared: Boolean(project) }))
        const moduleFiles = await recordModuleSteps(process.cwd(), dir, moduleSteps)
        const { settingsSummary } = await import('../modules/settings')
        await recordModuleVersions(process.cwd(), dir, config.moduleSelections ?? [], randomUUID)
        for (const file of moduleFiles) out(`wrote ${path.relative(process.cwd(), file)}\n`)
        for (const line of settingsSummary(config.moduleSelections ?? [])) out(`${line}\n`)
      } finally {
        await project?.close()
      }
    }
    if (sqlOnly) await generate()
    else {
      const { withProjectConfigLock } = await import('../project/config-lock')
      await withProjectConfigLock(process.cwd(), generate)
    }
    // The auth store keeps a connection pool open.
    if (!opts.custom) process.exit(0)
  })

  folderOptions(migration.command('check').description('Report, writing nothing, what keeps the migrations and protobase.snapshot.json from matching the config, and warn of statements that lock reads or take from older code unmarked; exit code 1 when anything but a warning is found, for CI')).action(async (opts: FolderOptions) => {
    const { config, auth } = await loadAuthTarget(opts)
    const [{ checkMigrations }, { fileWarnings }, { readMigrationFiles }, { configModules }] = await Promise.all([import('./snapshot/check'), import('./older-code/lint-files'), import('./snapshot/migration-files'), import('../config/project-modules')])
    const dir = path.resolve(opts.dir)
    const { checkModuleVersions, requireRecordedModuleSteps } = await import('../modules/migrations')
    await requireRecordedModuleSteps(dir, config.appModules)
    const found = [
      ...await checkMigrations(process.cwd(), dir, auth, await configModules(config)),
      ...await checkModuleVersions(process.cwd(), dir, config.moduleSelections),
    ]
    out(fileWarnings(await readMigrationFiles(dir)).map((line) => `warning: ${line}\n`).join(''))
    if (found.length === 0) {
      out('the migrations and protobase.snapshot.json match the config\n')
      return
    }
    out(found.map((line) => `${line}\n`).join(''))
    process.exitCode = 1
  })

  folderOptions(
    migration
      .command('baseline')
      .description("Describe in protobase.snapshot.json, from DATABASE_URL read once, the auth store of a project whose auth migrations came before it, and the schema modules it does not record yet, with a numbered migration that changes nothing"),
  ).action(async (opts: FolderOptions) => {
    const { config, auth } = await loadAuthTarget(opts)
    const url = process.env.DATABASE_URL
    if (!url) throw new Error("No database: set DATABASE_URL to the project's database with its migrations applied")
    const [{ writeBaseline }, { configModules }] = await Promise.all([import('./baseline/write-baseline'), import('../config/project-modules')])
    const file = await writeBaseline({ projectDir: process.cwd(), dir: path.resolve(opts.dir), auth, modules: await configModules(config), url, protobaseVersion, newId: randomUUID })
    out(`wrote ${path.relative(process.cwd(), file)} and protobase.snapshot.json: apply it with the project's migrations, then run \`protobase migration\`\n`)
  })

  migration
    .command('contract')
    .description('Sign off the update that turned a sign-in module off with --off archive or delete: write the next migration, which archives what it retired once that update served long enough')
    .option('--dir <dir>', 'migrations folder', 'db/migrations')
    .option('--hours <hours>', 'the hours the file that turned it off must have been applied for, before the migration applies', '24')
    .action(async (opts: { dir: string; hours: string }) => {
      const [{ writeContract }, { signOffHours }] = await Promise.all([import('./sign-off/contract'), import('./sign-off/signed-off-file')])
      const file = await writeContract({ projectDir: process.cwd(), dir: path.resolve(opts.dir), hours: signOffHours(opts.hours), protobaseVersion, newId: randomUUID })
      out(`wrote ${path.relative(process.cwd(), file)} and protobase.snapshot.json: apply it with the project's migrations once the update has served for ${opts.hours} hours\n`)
    })

  migration
    .command('delete')
    .description('Write the next migration, which drops for good what `contract` archived of a sign-in module, once nothing wrote it for a period')
    .argument('<module>', 'the archived module, such as organizations')
    .option('--dir <dir>', 'migrations folder', 'db/migrations')
    .option('--hours <hours>', 'the hours since the archive was applied, through which retired.writes must count no write of it', '168')
    .action(async (module: string, opts: { dir: string; hours: string }) => {
      const [{ writeDelete }, { signOffHours }] = await Promise.all([import('./sign-off/delete'), import('./sign-off/signed-off-file')])
      const file = await writeDelete({ projectDir: process.cwd(), dir: path.resolve(opts.dir), module, hours: signOffHours(opts.hours), protobaseVersion, newId: randomUUID })
      out(`wrote ${path.relative(process.cwd(), file)} and protobase.snapshot.json: apply it with the project's migrations\n`)
    })

  migration
    .command('up')
    .description("Rewrite protobase.snapshot.json in this version's format")
    .action(async () => {
      const { upgradeSnapshot } = await import('./snapshot/up')
      out(`${await upgradeSnapshot(process.cwd())}\n`)
    })
}
