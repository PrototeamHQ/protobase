import { statSync } from 'node:fs'
import path from 'node:path'
import { Command, InvalidArgumentError } from 'commander'
import { registerBuckets } from './buckets/register'
import { registerEffects } from './effects/register'
import { databaseCommands, readsDatabaseUrl, stopOnEnd, useProjectPostgres } from './db/command-database'
import { defaultConnectionEnv, isConnectionString, resolveConnectionUrl } from './db/connection-url'
import { parseHosts } from './dev/hosts'
import { loadNearestEnvFile } from './dev/env'
import { parsePort } from './mobile/arguments'
import { placeholderSecretWarning } from './project/placeholder-secret'
import { registerOrganizations } from './organizations/register'
import { registerFiles } from './files/register'
import { registerEject } from './eject/register'
import { registerEncryption } from './encryption/register'
import { registerMigration } from './migration/register'
import { registerMobile } from './mobile/register'
import { registerNotifications } from './notifications/register'
import { registerRelay } from './relay/register'
import { registerSkill } from './skill/register'
import { registerImport } from './supabase/register'
import { registerToken, registerUsers } from './users/register'
import type { UiSection } from './scaffold/ui-file'
import type { DevOptions } from './dev/run'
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

// Before any command runs; --help and --version run anywhere.
program.hook('preAction', () => checkProjectVersion(process.cwd()))

// The command's top-level name, such as users for `users create`.
const topCommand = (command: Command): Command => (command.parent && command.parent !== program ? topCommand(command.parent) : command)

// What leaves the project's own PostgreSQL the running command uses: as the command ends, or as the process exits first,
// which some commands end themselves, so it waits for the server synchronously, as an exit handler must.
let leaveDatabase = () => undefined as void

// The project's own PostgreSQL for a command reading DATABASE_URL, but not one run --without-database or given another
// database.
program.hook('preAction', async (_program, command) => {
  if (!databaseCommands.includes(topCommand(command).name()) || command.opts().withoutDatabase) return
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
  .option('--without-database', 'check only what the config and the migrations tell, listing the checks skipped')
  .action(async (connection: string | undefined, opts) => {
    loadNearestEnvFile(process.cwd())
    if (opts.withoutDatabase) {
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

type SharedDevOptions = Omit<DevOptions, 'envVar' | 'jobs'>

const runUiDevAgainst = async (api: string, options: SharedDevOptions) => {
  const [{ runUiDev }, { remoteApiOrigin }] = await Promise.all([import('./dev/run-ui'), import('./dev/remote-api')])
  return runUiDev({ ...options, api: remoteApiOrigin(api) }, out)
}

const runFullDev = async (envVar: string, jobs: boolean, options: SharedDevOptions) => {
  const [{ runDev }, { urlPortWarning }] = await Promise.all([import('./dev/run'), import('./dev/url-port')])
  const server = await runDev({ ...options, envVar, jobs }, out)
  warn(placeholderSecretWarning(process.env))
  warn(urlPortWarning(process.env, options.port))
  return server
}

program
  .command('dev')
  .description('Serve the admin app and API for the project in the current directory')
  .option('--port <port>', "port for the app and API, kept as the project's port (default: the kept one, else a free random one)", parsePort)
  .option('--env <variable>', 'environment variable holding the database URL', 'DATABASE_URL')
  .option('--allowed-hosts <hosts>', 'extra Host headers to accept, comma separated; a leading dot matches subdomains (.trycloudflare.com)')
  .option('--cache-dir <dir>', "Vite's dependency cache, so parallel dev servers do not share one")
  .option('--extend <dir>', 'merge the protobase.config.ts and protobase.ui.tsx in this folder before the project\'s, repeatable', collect, [])
  .option('--no-jobs', "run none of the app's jobs and deliver none of its events, such as against its hosted database")
  .option('--api <url>', 'serve the admin app alone, with the API of the running Protobase instance at this URL; no database or API process')
  .action(async (opts) => {
    const [{ resolveExtensions }, { writeProjectTypes }, { devPort }] = await Promise.all([import('./project/extensions'), import('./project/project-types'), import('./dev/dev-port')])
    await writeProjectTypes(process.cwd())
    const shared = {
      extensions: resolveExtensions(opts.extend),
      port: await devPort(process.cwd(), opts.port),
      projectDir: process.cwd(),
      cacheDir: opts.cacheDir && path.resolve(opts.cacheDir),
      allowedHosts: parseHosts(opts.allowedHosts),
    }
    const server = opts.api ? await runUiDevAgainst(opts.api, shared) : await runFullDev(opts.env, opts.jobs, shared)
    process.once('SIGINT', () => void server.close().then(() => process.exit(0)))
    process.once('SIGTERM', () => void server.close().then(() => process.exit(0)))
  })

program
  .command('build')
  .description('Build the deploy bundle of the project in the current directory: its config module, the admin app with the project\'s UI as a plugin, and the manifest')
  .option('--out <dir>', 'output folder', 'dist')
  .option('--bun', "have Bun's bundler write the config module, for a bundle only Bun serves (needs bun on PATH)", false)
  .option('--extend <dir>', 'merge the protobase.config.ts and protobase.ui.tsx in this folder before the project\'s, repeatable', collect, [])
  .option('--source-maps', 'end each script with a //# debugId= comment and write its source map, carrying the same id, beside it', false)
  .option('--strict', 'fail on what it otherwise warns of in the pages, such as a name a nearer record shadows', false)
  .action(async (opts) => {
    const [{ buildDeployBundle }, { manifestFile }, { resolveExtensions }, { writeProjectTypes }] = await Promise.all([
      import('./build/deploy-bundle'),
      import('./bundle/manifest'),
      import('./project/extensions'),
      import('./project/project-types'),
    ])
    const extensions = resolveExtensions(opts.extend)
    await writeProjectTypes(process.cwd())
    const onWarning = (message: string) => process.stderr.write(`warning: ${message}\n`)
    const manifest = await buildDeployBundle({ projectDir: process.cwd(), outDir: path.resolve(opts.out), bun: opts.bun, extensions, sourceMaps: opts.sourceMaps, onWarning, strict: opts.strict })
    const packages = manifest.nodeModules ? `, ${manifest.nodeModules}/` : ''
    const plugins = manifest.plugins.length > 0 ? ` with plugins ${manifest.plugins.map((plugin) => plugin.name).join(', ')}` : ''
    out(`built ${opts.out}: ${manifest.server}${packages}, ${manifest.public}/${plugins} and ${manifestFile} (api ${manifest.api.join(', ')})\n`)
  })

program
  .command('types')
  .description("Write .protobase/tsconfig.json, which the project's tsconfig.json extends: the types of the @protobase packages the project builds with")
  .action(async () => {
    const { typesFile, writeProjectTypes } = await import('./project/project-types')
    await writeProjectTypes(process.cwd())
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
  .command('build-plugin')
  .description('Build a plugin the admin app loads at runtime: its protobase.ui.tsx as one ES module, its stylesheet and plugin.json')
  .argument('[dir]', 'the plugin folder, holding protobase.ui.tsx', '.')
  .option('--out <dir>', 'output folder (default: dist in the plugin folder)')
  .option('--name <name>', "the plugin's name (default: its package.json name)")
  .option('--source-maps', 'end each script with a //# debugId= comment and write its source map, carrying the same id, beside it', false)
  .action(async (dir: string, opts) => {
    const pluginDir = path.resolve(dir)
    const outDir = path.resolve(opts.out ?? path.join(dir, 'dist'))
    const { buildPlugin, pluginManifestFile } = await import('./build/plugin-build')
    const manifest = await buildPlugin({ pluginDir, outDir, sourceMaps: opts.sourceMaps, ...(opts.name && { name: opts.name }) })
    const shown = path.relative(process.cwd(), outDir)
    out(`built ${shown.startsWith('..') ? outDir : shown || '.'}: ${pluginManifestFile}, ${manifest.entry} and ${manifest.css} (${manifest.name}, plugin API ${manifest.api}${manifest.protobase ? `, Protobase ${manifest.protobase}` : ''})\n`)
  })

program
  .command('build-shell', { hidden: true })
  .description("Build the admin app every bundle shares, as @protobase/ui's package and the protobase image ship it")
  .argument('<out>', 'output folder')
  .option('--source-maps <dir>', 'end each script with a //# debugId= comment and write its source map, carrying the same id, to this folder')
  .action(async (outDir: string, opts) => {
    const { buildShell } = await import('./build/shell')
    const shell = await buildShell(path.resolve(outDir), opts.sourceMaps && path.resolve(opts.sourceMaps))
    out(`built ${outDir}: the shell of Protobase ${shell.protobase} (plugin API ${shell.pluginApi})\n`)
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
registerBuckets(program)
registerEffects(program)
registerEject(program)
registerFiles(program)
registerEncryption(program)
registerSkill(program)
registerImport(program)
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
    .catch((error: Error) => {
      if (error instanceof ExitSignal) {
        process.exitCode = error.code
        return
      }
      process.stderr.write(`error: ${errorMessage(error)}\n`)
      process.exitCode = 1
    })
