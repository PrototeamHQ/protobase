/** Whether the commands the next steps run are on PATH. */
export type Tools = { bun: boolean; docker: boolean }

// The steps as indented lines, after installing Bun, which runs every script, when it is not there.
const withBun = (steps: string[], tools: Tools) => {
  const lines = steps.map((line) => `  ${line}\n`).join('')
  if (tools.bun) return lines
  return `Bun 1.4 runs the project's scripts: install it first (https://bun.sh).\n\n${lines}`
}

// How the database starts: a PostgreSQL of the project's own needs nothing first; one in Docker is started by db:up,
// and without Docker the database is one of the user's.
const databaseStart = (database: { own: true } | { port: number }, tools: Tools) => {
  if ('own' in database) return []
  if (tools.docker) return [`bun run db:up          # Postgres 18 in Docker on port ${database.port}`]
  return ['# no Docker found: set DATABASE_URL in .env to a Postgres database of yours']
}

/**
 * What to run in a new project, from `cwd`'s point of view, until its admin app serves. `scripts` are those of the
 * project's package.json: a preset with a base seed loads it, and one with sample data offers it, before the first user,
 * who then owns the organizations the seeds wrote. Its own PostgreSQL starts with the first command that needs it; one
 * in Docker is started first. Without Bun, which runs every script, installing it comes first.
 */
export const nextSteps = (dir: string, scripts: Record<string, string>, database: { own: true } | { port: number }, tools: Tools) => {
  const steps = [
    `cd ${dir}`,
    'bun install',
    ...databaseStart(database, tools),
    'own' in database ? 'bun run db:migrate     # downloads PostgreSQL 18 once and keeps its data in .protobase/postgres' : 'bun run db:migrate',
    ...('db:seed:base' in scripts ? ['bun run db:seed:base'] : []),
    ...('db:seed' in scripts ? ['bun run db:seed --scale small   # optional: sample data, replacing the app tables'] : []),
    'bun run protobase users create you@example.com --generate-password',
    "bun run dev            # prints the app's address, on a port the project keeps",
  ]
  return withBun(steps, tools)
}

/**
 * What to run in a new project on an existing database, its packages installed, until its admin app serves: the first
 * of them is the first that writes to the database, adding the auth schema sign-in keeps its users in, or on a
 * Supabase database, `supabase`, Better Auth's tables and the view over Supabase's auth.users, in `app_auth`.
 */
export const databaseNextSteps = (dir: string, tools: Tools, supabase = false) =>
  withBun(
    [
      `cd ${dir}`,
      supabase
        ? "bun run db:migrate     # the first write to the database: app_auth, a view over auth.users and Better Auth's tables, and migrations.applied"
        : 'bun run db:migrate     # the first write to the database: the auth schema, and migrations.applied',
      'bun run protobase users create you@example.com --generate-password',
      "bun run dev            # prints the app's address, on a port the project keeps",
    ],
    tools,
  )
