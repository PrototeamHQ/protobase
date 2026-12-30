import { statSync } from 'node:fs'
import path from 'node:path'
import { Command, InvalidArgumentError } from 'commander'
import { registerBuckets } from './buckets/register'
import { registerEffects } from './effects/register'
import { databaseCommands, readsDatabaseUrl, stopOnEnd, useProjectPostgres } from './db/command-database'
import { defaultConnectionEnv, isConnectionString, resolveConnectionUrl } from './db/connection-url'
import { loadNearestEnvFile } from './dev/env'
import { devServerOptions, runDevCommand } from './dev/command'
import { devDevice } from './mobile/dev-device'
import { placeholderSecretWarning } from './project/placeholder-secret'
import { registerOrganizations } from './organizations/register'
import { registerFiles } from './files/register'
import { registerEject } from './eject/register'
import { registerEncryption } from './encryption/register'
import { registerModules } from './modules/register'
import { registerMigration } from './migration/register'
import { registerMobile } from './mobile/register'
import { registerPlatforms } from './mobile/register-platform'
import { registerNotifications } from './notifications/register'
import { registerRelay } from './relay/register'
import { registerSkill } from './skill/register'
import { registerImport } from './supabase/register'
import { registerToken, registerUsers } from './users/register'
import type { UiSection } from './scaffold/ui-file'
import { ExitSignal } from './exit-signal'
import { errorMessage } from './error-message'
import { protobaseVersion } from './version/version'
import { checkProjectVersion } from './version/project-version'

// Each command imports what it runs when it runs, so that --help and a command that needs little start fast.
const out = (text: string) => process.stdout.write(text)

const warn = (message: string | undefined) => message && process.stderr.write(`warning: ${message}\n`)

const collect = (value: string, previous: string[]) => [...previous, value]

const uiSection = (value: string): UiSection => {
  if (value === 'names' || value === 'list') return value
  throw new InvalidArgumentError('expected names or list')
}

const collectSection = (value: string, previous: UiSection[]) => [...previous, uiSection(value)]

export const program = new Command('protobase')
  .description('Protobase command line')
  .version(protobaseVersion, '-v, --version', 'print the Protobase version')
  // A command's options follow it, so `run` passes the ones after its script to the script.
  .enablePositionalOptions()
  .option('--json', 'report command errors as JSON')

// Before any command runs; --help and --version run anywhere.
let jsonOutput = false
program.hook('preAction', (_program, command) => {
  jsonOutput = Boolean(command.optsWithGlobals().json)
  // `types --setup` takes the framework packages, and so the version they ask for, out of the project.
  if (!(command.name() === 'types' && command.opts().setup)) checkProjectVersion(process.cwd())
})

// The command's top-level name, such as users for `users create`.
const topCommand = (command: Command): Command => (command.parent && command.parent !== program ? topCommand(command.parent) : command)

// What leaves the project's own PostgreSQL the running command uses: as the command ends, or as the process exits first,
// which some commands end themselves, so it waits for the server synchronously, as an exit handler must.
let leaveDatabase = () => undefined as void

// The project's own PostgreSQL for a command reading DATABASE_URL, but not one run --without-database or given another
// database.
program.hook('preAction', async (_program, command) => {
  const name = topCommand(command).name()
  if (['doctor', 'migration', 'migrate'].includes(name) && !command.opts().withoutDatabase) {
    const [{ loadModulesForCommand }, { resolveExtensions }] = await Promise.all([import('./modules/preflight'), import('./project/extensions')])
    const configDir = name === 'doctor' ? path.resolve(command.opts().config) : undefined
    const config = await loadModulesForCommand(process.cwd(), 'tool', resolveExtensions(command.optsWithGlobals().extend ?? []), { configDir })
    if (name === 'doctor' || name === 'migrate') {
      const { requireRecordedSettings } = await import('./modules/settings')
      requireRecordedSettings(config.moduleSelections)
    }
    if (name === 'migrate' || name === 'migration') {
      const { pendingModuleSteps, requireFinishedModuleForgets, requireRecordedModuleSteps } = await import('./modules/migrations')
      const dir = path.resolve(command.optsWithGlobals().dir ?? 'db/migrations')
      if (name === 'migrate') {
        await requireFinishedModuleForgets(process.cwd(), dir)
        await requireRecordedModuleSteps(dir, config.appModules)
      } else await pendingModuleSteps(dir, config.appModules)
    }
  }
  if (!databaseCommands.includes(name) || command.opts().withoutDatabase) return
  if (!readsDatabaseUrl(command.args, command.opts().env)) return
  leaveDatabase = stopOnEnd(await useProjectPostgres(process.cwd(), (text) => process.stderr.write(text)))
})

program
  .command('scaffold')
  .description('Generate or update config/<resource>/data.ts from a Postgres database')
  .argument('[args...]', 'connection string (default: DATABASE_URL from the environment or .env) followed by an optional target: all, schema, schema.table, schema.table.column')
  .option('--env <variable>', 'read the connection string from this environment variable')
  .option('--config <dir>', 'config folder', 'config')
  .option('--yes', 'accept all proposals without asking', false)
  .option('--dry-run', 'print a diff instead of writing files', false)
  .option('--ui', 'also write config/<resource>/ui.ts (names and list)', false)
  .option('--ui-list', 'write only the list section of ui.ts', false)
  .option('--ui-section <name>', 'write only this ui.ts section (names or list), repeatable', collectSection, [])
  .option('--exclude <table>', 'skip a schema or schema.table, repeatable', collect, [])
  .action(async (args: string[], opts) => {
    loadNearestEnvFile(process.cwd())
    const [first, ...rest] = args
    const fromArgument = !opts.env && first !== undefined && isConnectionString(first)
    const url = resolveConnectionUrl(fromArgument ? first : undefined, opts.env)
    const [target, ...extra] = fromArgument ? rest : args
    if (extra.length > 0) throw new Error(`Unexpected argument "${extra[0]}"`)
    const ui: UiSection[] = opts.ui ? ['names', 'list'] : [...opts.uiSection, ...(opts.uiList ? ['list' as const] : [])]
    const { runScaffold } = await import('./scaffold/run')
    await runScaffold(
      {
        url,
        target,
        configDir: path.resolve(opts.config),
        yes: opts.yes,
        dryRun: opts.dryRun,
        ui: [...new Set(ui)],
        excludes: opts.exclude,
      },
      out,
    )
  })

program
  .command('doctor')
  .description("Check a config folder against the database, and the database against the server's startup checks; with --without-database, what the project alone tells")
  .argument('[connection]', 'connection string (default: DATABASE_URL from the environment or .env)')
  .option('--env <variable>', 'read the connection string from this environment variable')
  .option('--config <dir>', 'config folder', 'config')
  .option('--json', 'report command errors as JSON')
  .option('--without-database', 'check only what the config and the migrations tell, listing the checks skipped')
  .action(async (connection: string | undefined, opts) => {
    if (opts.withoutDatabase) {
      loadNearestEnvFile(process.cwd())
      if (connection || opts.env) throw new Error('Pass a connection string or --env, or --without-database, not both')
      const { runDoctorWithoutDatabase } = await import('./doctor/run-without-database')
      const { errors } = await runDoctorWithoutDatabase({ configDir: path.resolve(opts.config), projectDir: process.cwd() }, out)
      if (errors > 0) process.exitCode = 1
      return
    }
    if (!connection && !opts.env && !process.env[defaultConnectionEnv]) {
      throw new Error(`Pass a connection string or --env <VARIABLE>, or set ${defaultConnectionEnv} in .env; --without-database checks what the project alone tells`)
    }
    const url = resolveConnectionUrl(connection, opts.env)
    const { runDoctor } = await import('./doctor/run')
    const { errors } = await runDoctor({ url, configDir: path.resolve(opts.config), projectDir: process.cwd(), startupChecks: true }, out)
    if (errors > 0) process.exitCode = 1
  })

devServerOptions(program.command('dev').description('Serve the admin app and API for the project in the current directory; with --ios or --android, also run the app live, as protobase ios dev and android dev do'))
  .option('--ios', 'also run the iOS app live against this server, as protobase ios dev does')
  .option('--android', 'also run the Android app live against this server, as protobase android dev does')
  .option('--target <id>', 'with --ios or --android: the simulator, emulator or Android device to run on (default: Capacitor asks)')
  .action((opts) => runDevCommand(opts, devDevice(opts)))

program
  .command('build')
  .description('Build the deploy bundle of the project in the current directory: its config module, the admin app and the manifest')
  .option('--out <dir>', 'output folder', 'dist')
  .option('--json', 'report command errors as JSON')
  .option('--bun', "have Bun's bundler write the config module, for a bundle only Bun serves (needs bun on PATH)", false)
  .option('--extend <dir>', 'merge the protobase.config.ts in this folder before the project\'s, repeatable', collect, [])
  .option('--source-maps', 'end each script with a //# debugId= comment and write its source map, carrying the same id, beside it', false)
  .option('--strict', 'fail on what it otherwise warns of in the pages, such as a name a nearer record shadows', false)
  .action(async (opts) => {
    const [{ buildDeployBundle }, { manifestFile }, { resolveExtensions }, { readSigningKey }] = await Promise.all([
      import('./build/deploy-bundle'),
      import('./bundle/manifest'),
      import('./project/extensions'),
      import('@protobase/server/mobile-release'),
    ])
    const extensions = resolveExtensions(opts.extend)
    const onWarning = (message: string) => process.stderr.write(`warning: ${message}\n`)
    const manifest = await buildDeployBundle({ projectDir: process.cwd(), outDir: path.resolve(opts.out), bun: opts.bun, extensions, sourceMaps: opts.sourceMaps, onWarning, strict: opts.strict, signingKey: readSigningKey(process.env) })
    const packages = manifest.nodeModules ? `, ${manifest.nodeModules}/` : ''
    out(`built ${opts.out}: ${manifest.server}${packages}, ${manifest.public}/ and ${manifestFile} (api ${manifest.api.join(', ')})\n`)
  })

program
  .command('types')
  .option('--json', 'report command errors as JSON')
  .description("Write .protobase/tsconfig.json, which the project's tsconfig.json extends: the types of the @protobase packages the project builds with")
  .option('--setup', 'instead move the project onto @protobase/types: take the packages it replaces out of package.json, extend its tsconfig.json and update bun.lock', false)
  .action(async (opts) => {
    if (opts.setup) {
      // The config stays unread: it may import a package this removes and only the place that builds the app has.
      const { setUpTypes } = await import('./types-setup/set-up-types')
      await setUpTypes(process.cwd(), out)
      return
    }
    const { typesFile, writeProjectTypes } = await import('./project/project-types')
    const { loadModulesForCommand } = await import('./modules/preflight')
    const config = await loadModulesForCommand(process.cwd(), 'tool')
    await writeProjectTypes(process.cwd(), config.appModules)
    out(`wrote ${typesFile}\n`)
  })

program
  .command('run')
  .description("Run a project script, such as a seed, under Bun; a bundled project's script gets the CLI's @protobase packages")
  .argument('<file>', 'the script')
  .argument('[args...]', "the script's own arguments")
  .passThroughOptions()
  .allowUnknownOption()
  .action(async (file: string, args: string[]) => {
    const { runScript } = await import('./run/run-script')
    process.exitCode = await runScript(process.cwd(), file, args)
  })

program
  .command('build-shell', { hidden: true })
  .description("Build the admin app every bundle shares, as @protobase/ui's package and the protobase image ship it")
  .argument('<out>', 'output folder')
  .option('--source-maps <dir>', 'end each script with a //# debugId= comment and write its source map, carrying the same id, to this folder')
  .action(async (outDir: string, opts) => {
    const { buildShell } = await import('./build/shell')
    const shell = await buildShell(path.resolve(outDir), opts.sourceMaps && path.resolve(opts.sourceMaps))
    out(`built ${outDir}: the shell of Protobase ${shell.protobase}\n`)
  })

program
  .command('build-serve')
  .description('Bundle the serve runtime into one file for Bun: bun --no-install protobase-serve.js <bundle.js>')
  .option('--out <file>', 'output file', 'dist/protobase-serve.js')
  .option('--bun', "have Bun's bundler write the file (needs bun on PATH)", false)
  .action(async (opts) => {
    const { buildServeRuntime } = await import('./build/serve-runtime')
    await buildServeRuntime({ outFile: path.resolve(opts.out), bun: opts.bun })
    out(`built ${opts.out}\n`)
  })

program
  .command('serve')
  .description('Serve a bundle written by `protobase build` until SIGTERM or SIGINT: a folder as a host serves it, a config module as its API alone')
  .argument('<bundle>', 'the bundle folder, e.g. dist, or its dist/protobase.config.js')
  .action(async (bundle: string) => {
    loadNearestEnvFile(process.cwd())
    warn(placeholderSecretWarning(process.env))
    // Under Bun the bundle gets the CLI's own host modules, as the runtime image gives them; under Node they resolve
    // from the node_modules next to the bundle.
    const { provideHostModules } = await import('./serve/host-modules')
    provideHostModules()
    if (statSync(bundle).isDirectory()) await (await import('./serve/serve-dir')).serveBundleDir(bundle, process.env, out)
    else await (await import('./serve/serve-bundle')).serveBundle(bundle, process.env, out)
  })

program
  .command('worker')
  .description("Run the jobs of a bundle from `protobase build` in a process of their own, until SIGTERM or SIGINT, as `serve` runs them beside the API")
  .argument('<bundle>', 'the bundle folder, e.g. dist, or its dist/protobase.config.js')
  .action(async (bundle: string) => {
    loadNearestEnvFile(process.cwd())
    // The bundle's jobs get the host modules as `serve` gives them.
    const { provideHostModules } = await import('./serve/host-modules')
    provideHostModules()
    const [{ loadWorkerBundle, startWorker }, { projectErrorReporter }, { appFilesIn }, { reportCrashes }, { closeOnSignals }] = await Promise.all([
      import('./worker/start-worker'),
      import('./project/error-reporter'),
      import('./project/app-files'),
      import('./serve/crash-reports'),
      import('./serve/signals'),
    ])
    const { config, builtAt } = await loadWorkerBundle(bundle)
    const reporter = await projectErrorReporter(config, process.env, appFilesIn(bundle))
    if (reporter) reportCrashes(reporter)
    const worker = await startWorker({ config, databaseUrl: process.env.DATABASE_URL || undefined, ...(builtAt !== undefined && { builtAt }) })
    closeOnSignals(worker.stop)
    out(`protobase worker running ${worker.jobs} job${worker.jobs === 1 ? '' : 's'}\n`)
  })

registerUsers(program)
registerOrganizations(program)
registerToken(program)
registerMigration(program)
registerModules(program)
registerBuckets(program)
registerEffects(program)
registerEject(program)
registerFiles(program)
registerEncryption(program)
registerSkill(program)
registerImport(program)
registerPlatforms(program)
registerMobile(program)
registerNotifications(program)
registerRelay(program)

// Central error handler: commands throw, the user sees one line.
export const run = (argv: string[]) =>
  program
    .parseAsync(argv)
    .finally(() => {
      const leave = leaveDatabase
      leaveDatabase = () => undefined
      leave()
    })
    .catch(async (error: Error) => {
      if (error instanceof ExitSignal) {
        process.exitCode = error.code
        return
      }
      if (jsonOutput) {
        const { moduleErrorDetails } = await import('./modules/error-details')
        process.stderr.write(`${JSON.stringify({ error: errorMessage(error), ...moduleErrorDetails(error) })}\n`)
      } else process.stderr.write(`error: ${errorMessage(error)}\n`)
      process.exitCode = 1
    })
