import { migrationsDir } from '../migration/migrate-project'
import { convertedCronJobs, type PlannedCronJob } from './cron-plan'
import { providerFate, type ProviderCount } from './identity-providers'
import type { ImportManifest } from './import-state'
import { apiKeysSection } from './report-api-keys'

/** Protobase Cloud's Starter plan holds this much data; the import reports a larger database, it does not refuse it. */
const starterBytes = 500 * 1024 * 1024

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

const code = (text: string) => `\`${text.replaceAll('`', "'")}\``

const section = (title: string, intro: string, items: string[] | undefined, unreadable = 'The importing role could not read them; list them in the Supabase dashboard.') =>
  `## ${title}\n\n${items === undefined ? unreadable : items.length === 0 ? 'None.' : `${intro}\n\n${items.map((item) => `- ${item}`).join('\n')}`}\n`

const secretName = (secret: { name: string | null; description: string }) => `${secret.name ?? 'unnamed'}${secret.description ? `: ${secret.description}` : ''}`

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

const trigger = (one: ImportManifest['httpTriggers'][number]) => `${one.trigger} on ${one.schema}.${one.table}, calling ${one.function}`

const cronJob = (job: PlannedCronJob) => `${job.name ?? 'unnamed'}, ${code(job.schedule)}`

/**
 * Where the import wrote its migrations, relative to the project; the variable it read the database's URL from; and
 * its schema migration, which the project's migrations applied before the second run.
 */
export type ImportTarget = { dir: string; env: string; applied: string }

/**
 * The statements that record `applied` in `migrations.applied`, which make that table with an earlier Protobase's record
 * from `public.schema_migrations` when it has none, as the first `protobase migrate` would (`adoptPublicRecord`).
 */
const recordApplied = (applied: string) =>
  [
    'create schema if not exists migrations;',
    "do $$ begin if to_regclass('migrations.applied') is null then",
    'create table migrations.applied (name text primary key, applied_at timestamptz not null default now());',
    "if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'schema_migrations' and column_name in ('name', 'applied_at')) = 2 then",
    'insert into migrations.applied (name, applied_at) select name, applied_at from public.schema_migrations;',
    'end if; end if; end $$;',
    `insert into migrations.applied (name) values ('${applied}') on conflict do nothing;`,
  ].join(' ')

/**
 * How the steps of the config the import wrote reach its database: `protobase migration` compared with that database,
 * then `protobase migrate` on it, which applies db/migrations alone, so the import's own files go there first when it
 * wrote elsewhere, and by its record of applied files, so the schema migration another runner applied is recorded there
 * first.
 */
const applying = ({ dir, env, applied }: ImportTarget) => {
  const moved = dir === migrationsDir ? '' : `move the import's migrations from \`${dir}\` into \`${migrationsDir}\`, which \`protobase migrate\` applies; `
  const adopted = `if a runner other than \`protobase migrate\` applied \`${applied}\`, record it as applied, so it is not applied again, with what an earlier Protobase recorded in \`public.schema_migrations\`, which \`protobase migrate\` copies only into a \`migrations.applied\` it makes itself: \`${recordApplied(applied)}\`; then `
  // `migration` compares with the database DATABASE_URL names, so it reads the one `migrate` applies to.
  const recording = env === 'DATABASE_URL' ? '`protobase migration`' : `\`protobase migration\` with \`DATABASE_URL\` set to \`${env}\`'s URL`
  return `${moved}${adopted}run ${recording}, then \`protobase migrate${env === 'DATABASE_URL' ? '' : ` --env ${env}`}\``
}

/** pg_cron's jobs the import scheduled again or made recurring jobs. */
const cronCarried = (jobs: PlannedCronJob[]) =>
  jobs.flatMap((job) => {
    if (job.outcome.kind === 'rescheduled') return [`pg_cron job ${cronJob(job)}${job.active ? '' : ', inactive'}`]
    if (job.outcome.kind === 'converted') return [`pg_cron job ${cronJob(job)}, as the recurring job ${code(`jobs/${job.outcome.file}.ts`)}`]
    return []
  })

/** pg_cron's jobs left for a person, each with why. */
const cronLeft = (jobs: PlannedCronJob[] | undefined) =>
  jobs?.flatMap((job) => (job.outcome.kind === 'left' ? [`${cronJob(job)}: ${code(job.command)}, ${job.outcome.reason}`] : []))

/** What a person does before the converted pg_cron jobs run, or nothing when the import converted none. */
const recurringJobs = (manifest: ImportManifest, jobsWired: boolean, target: ImportTarget) => {
  if (convertedCronJobs(manifest.cronJobs).length === 0) return []
  const wiring = jobsWired ? '`protobase.config.ts` declares them in its `jobs`, each with its schedule.' : '`protobase.config.ts` could not be changed: declare each of them in its `jobs`, by the name of its file, with its schedule and `maxAttempts: 1`.'
  return [
    `## Recurring jobs\n\nThe import wrote pg_cron's jobs it could convert in \`jobs/\`, each running its SQL as the app's database role, once per time and without retries, as pg_cron did. ${wiring} They run once the database has the jobs schema: ${applying(target)}.\n`,
  ]
}

const tableName = (table: { schema: string; table: string }) => `${table.schema}.${table.table}`

/** What the app's supabase-js Realtime listeners need, which the app's own socket no longer serves. */
const listenersMove =
  "The app serves no Realtime socket of its own, so the app's `supabase.channel(...)` listeners hear nothing until they move to `createRealtimeClient(...).channel(...)` of `@protobase/client/realtime` and the app runs with its realtime relay and the relay's changes service, protobase-changes. A listener there follows one table of the `public` schema: one of a whole schema becomes one listener per table, with its `table`, and one of another schema, such as `auth.users`, has none. See Supabase Realtime in the docs."

/** The tables of the `supabase_realtime` publication the scaffold gave `.live()`, or nothing when it gave none. */
const liveTables = (live: string[]) => {
  if (live.length === 0) return []
  return [
    `## Live tables

The \`supabase_realtime\` publication sent these tables' changes to Realtime clients, so the scaffold gave each resource \`.live()\`. ${listenersMove}

${live.map((table) => `- ${table}`).join('\n')}
`,
  ]
}

/** What the import made again through an extension's own API, or kept since the project's database runs the extension. */
const carried = (manifest: ImportManifest) => [
  ...cronCarried(manifest.cronJobs ?? []),
  ...(manifest.vaultReplayed ? (manifest.vaultSecrets ?? []).map((secret) => `Vault secret ${secretName(secret)}`) : []),
  ...(manifest.queuesReplayed ? (manifest.queues ?? []).filter((queue) => !queue.partitioned).map((queue) => `pgmq queue ${queue.name}, with ${plural(queue.messages, 'message')}`) : []),
  ...(manifest.httpSent ? manifest.httpTriggers.map((one) => `HTTP trigger ${trigger(one)}`) : []),
]

/** What pgmq's queues leave for a person: every queue without pgmq, and a partitioned queue's partitions with it. */
const queuesLeft = (manifest: ImportManifest) =>
  manifest.queues
    ?.filter((queue) => !manifest.queuesReplayed || queue.partitioned)
    .map((queue) => `${queue.name}${queue.partitioned ? ', partitioned' : ''}, with ${plural(queue.messages, 'message')}`)

/** What uses an extension Supabase dropped after Postgres 15, which a person converts. */
const conversions = (manifest: ImportManifest) => [
  ...manifest.hypertables.map((table) => `hypertable ${table.schema}.${table.table}, ${plural(table.rows, 'row')} in chunks the dump leaves out: make it a plain or pg_partman-partitioned table and copy its rows with \`INSERT … SELECT\``),
  ...manifest.routinesLeftOut.map((routine) => `function ${routine.name}, written in ${routine.language}: rewrite it in plpgsql or as a Protobase function`),
]

/** What became of one provider's identities. */
const providerLine = ({ provider, identities, unkeyed, unconfirmed }: ProviderCount) => {
  const fate = providerFate(provider)
  const counted = `${code(provider)}, ${identities} identit${identities === 1 ? 'y' : 'ies'}`
  if (fate.kind === 'none') return `${counted}: not carried over, ${fate.reason}`
  const name = code(fate.providerId)
  const unkeyedNote = unkeyed > 0 ? `; ${unkeyed} lack${unkeyed === 1 ? 's' : ''} the claim Better Auth keys ${name} accounts on and ${unkeyed === 1 ? 'is' : 'are'} not carried over` : ''
  const unconfirmedNote = unconfirmed > 0 ? `; ${unconfirmed} belong${unconfirmed === 1 ? 's' : ''} to users who never confirmed their address, whom Supabase refused, and ${unconfirmed === 1 ? 'is' : 'are'} not carried over` : ''
  const missing = unkeyedNote + unconfirmedNote
  return fate.builtIn
    ? `${counted}: accounts of Better Auth's ${name}${missing}`
    : `${counted}: accounts named ${name}, a provider Better Auth has not built in: set it up with Better Auth's generic OAuth plugin under that id${missing}`
}

const signInSection = (providers: ProviderCount[]) =>
  [
    '## Sign-in\n',
    "Supabase's users sign in with their own passwords once the migrations the import wrote are applied; those who never confirmed their address sign in by code instead. Sessions do not carry over, so everyone signs in once; MFA factors and passkeys are set up again. No imported user has a role in the app yet: give the admins theirs with `protobase users set-role <email> admin`.\n",
    providers.length === 0
      ? 'auth.identities is empty.\n'
      : `Each identity of a social provider became an account, which signs in once the provider is in \`auth.socialProviders\` of protobase.config.ts, with the client id and secret the Supabase project used. By provider:\n\n${providers.map((provider) => `- ${providerLine(provider)}`).join('\n')}\n`,
  ].join('\n')

/**
 * The import's report: what it loaded, and what it could not carry over, for a person or their AI assistant to finish.
 * `doctor` is `protobase doctor`'s output on the scaffolded config, or `undefined` when there was no config to check;
 * `jobsWired` whether protobase.config.ts declares the pg_cron jobs the load wrote in its `jobs`; `live` the tables, as
 * `schema.table`, whose resources the scaffold gave `.live()`; `providers` counts the loaded auth.identities by
 * provider; `where` the import wrote its migrations and the variable it read the database's URL from.
 */
export const importReport = (manifest: ImportManifest, doctor: string | undefined, jobsWired: boolean, live: string[], providers: ProviderCount[], where: Omit<ImportTarget, 'applied'> = { dir: migrationsDir, env: 'DATABASE_URL' }) =>
  [
    '# Supabase import\n',
    `Schemas ${manifest.schemas.join(', ')}, restored by the migration \`${manifest.migration}\`, and their data, loaded in one transaction.\n`,
    `The imported tables take ${megabytes(manifest.bytes)} in the source database${manifest.bytes > starterBytes ? `, more than the ${megabytes(starterBytes)} of the Starter plan: pick a larger plan` : `, within the ${megabytes(starterBytes)} of the Starter plan`}.\n`,
    `The migration leaves out ${manifest.leftOut} statement${manifest.leftOut === 1 ? '' : 's'} of the dump, as comments: grants to Supabase's own roles and the like.\n`,
    '## Rows loaded\n\nEach count matched the source before the load committed.\n\n| Table | Rows |\n| --- | --- |\n' +
      manifest.tables.map((table) => `| ${table.schema}.${table.table} | ${table.rows} |`).join('\n') +
      '\n',
    `## Applying the migrations\n\nThe import recorded in protobase.snapshot.json the framework's schema the config needs, such as the limits schema sign-in counts its tries in, which only \`protobase migrate\` applies, with the import's migrations: ${applying({ ...where, applied: manifest.migration })}.\n`,
    apiKeysSection(),
    signInSection(providers),
    section(
      'Made again',
      "A dump cannot carry these. The load made Vault's secrets and pgmq's queues again through each extension's own API, in the same transaction, and scheduled pg_cron's jobs again with `cron.schedule` where the project's database has pg_cron; elsewhere the import made them the app's recurring jobs, on the same schedule. pg_net sends the HTTP triggers' calls from the project's database, Database Webhooks' through the `supabase_functions.http_request` the migration creates.",
      carried(manifest),
    ),
    ...recurringJobs(manifest, jobsWired, { ...where, applied: manifest.migration }),
    section('Cron jobs', 'These pg_cron jobs did not come over, each for the reason it gives. Make each a Protobase recurring job, or schedule it where the database has pg_cron.', cronLeft(manifest.cronJobs)),
    ...liveTables(live),
    section(
      'Realtime tables',
      `The \`supabase_realtime\` publication sends these tables' changes to Realtime clients, but the scaffold made no resource of them, such as for a table without a primary key or one in auth or storage, so no page hears of their changes. Give each one of the \`public\` schema a resource with \`.live()\` where the app listens to its changes. ${listenersMove}`,
      manifest.realtimeTables.map(tableName).filter((table) => !live.includes(table)),
    ),
    section(
      'Vault secrets',
      "The project's database has no Vault, or the importing role could not read the secrets' values, so they stay in Supabase. Enter each again where the app reads it, such as an environment variable.",
      manifest.vaultReplayed ? [] : manifest.vaultSecrets?.map(secretName),
    ),
    section(
      'pgsodium encrypted columns',
      "pgsodium encrypts these columns with the Supabase project's root key, which never leaves Supabase, so the import copied their ciphertext as it is. The migration leaves out pgsodium's labels, its decrypted views and its encrypting triggers, as comments: they stay in Supabase. Export each column's values decrypted in Supabase, from its decrypted view (`decrypted_<table>` beside the table unless the table's label names another), and write them over the ciphertext; then declare the field `.encrypted()` and run `protobase encryption apply`, which encrypts them with the app's own key.",
      manifest.pgsodiumColumns.map((column) => `${column.schema}.${column.table}.${column.column}`),
    ),
    section(
      'pgmq queues',
      "pgmq owns its queues' tables, so the dump leaves them out. Make each again with pgmq where the project's database has it, partitioned ones with `pgmq.create_partitioned`, and send its messages again.",
      queuesLeft(manifest),
    ),
    section(
      'Extensions left out',
      "The project's database does not let the importing role create these, so the migration does not. Replace what the app uses them for, or have the database's administrator make them available.",
      manifest.extensionsLeftOut.map((extension) => `${extension.name} (schema ${extension.schema})`),
    ),
    section(
      'To convert',
      'Supabase dropped timescaledb, plv8, plls and plcoffee after Postgres 15. The migration restores a hypertable as a plain table without its rows, and leaves out a function in a language the project\'s database does not have, as comments; convert each.',
      conversions(manifest),
    ),
    section(
      'HTTP triggers',
      "These triggers call out over HTTP with pg_net or a database webhook, and the project's database has no pg_net. The migration keeps a trigger calling the app's own function, but nothing sends; it leaves out a webhook's. Move each call to a Protobase event subscription or job.",
      manifest.httpSent ? [] : manifest.httpTriggers.map(trigger),
    ),
    "## Storage files\n\nThe load restored Storage's buckets and objects with their policies, but a dump holds no file bytes. Run `protobase import supabase --storage-url https://<ref>.supabase.co` with the project's secret key in `SUPABASE_SERVICE_ROLE_KEY` to copy them into the app's Storage file provider; it writes what it copied to `supabase-import/storage.md`, and a rerun copies what is left.\n",
    section(
      'Edge Functions',
      'The import converted `supabase/functions` into `functions/`. Each function answers at `/api/functions/<name>`, and at `/api/sb/functions/v1/<name>` for `supabase.functions.invoke`.',
      manifest.functions.converted.map((fn) => (fn.public ? `${fn.name}, public: \`verify_jwt = false\`` : fn.name)),
    ),
    section('Packages added', "The functions import these, which the import added to package.json's dependencies. Install them.", manifest.functions.packages.map((pkg) => `${pkg.name} ${code(pkg.range)}`)),
    section('Edge Function code to rewrite', "Node and Bun lack these, or no npm package has them. Rewrite each, by hand or with an AI assistant.", manifest.functions.left),
    `## Indexes the scan guard needs\n\n${doctor === undefined ? 'No resources were scaffolded, so `protobase doctor` had nothing to check.' : `\`protobase doctor\` on the scaffolded config. The API refuses a read that no index serves; add each index it names in a migration of its own.\n\n\`\`\`\n${doctor.trimEnd()}\n\`\`\``}\n`,
  ].join('\n')
