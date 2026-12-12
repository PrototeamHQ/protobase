import { describe, expect, it } from 'vitest'
import { databaseNextSteps, nextSteps } from './next-steps'

const both = { bun: true, docker: true }
const own = { own: true as const }

describe('nextSteps', () => {
  it("migrates the project's own PostgreSQL, which needs nothing started first, Docker or not", () => {
    for (const docker of [true, false])
      expect(nextSteps('my-app', { 'db:migrate': '' }, own, { bun: true, docker })).toBe(
        [
          '  cd my-app',
          '  bun install',
          '  bun run db:migrate     # downloads PostgreSQL 18 once and keeps its data in .protobase/postgres',
          '  bun run protobase users create you@example.com --generate-password',
          "  bun run dev            # prints the app's address, on a port the project keeps",
          '',
        ].join('\n'),
      )
  })

  it('in Docker, starts the database, migrates, creates a user and serves a project without seeds', () => {
    expect(nextSteps('my-app', { 'db:migrate': 'bun db/migrate.ts' }, { port: 55432 }, both)).toBe(
      [
        '  cd my-app',
        '  bun install',
        '  bun run db:up          # Postgres 18 in Docker on port 55432',
        '  bun run db:migrate',
        '  bun run protobase users create you@example.com --generate-password',
        "  bun run dev            # prints the app's address, on a port the project keeps",
        '',
      ].join('\n'),
    )
  })

  it('loads the base seed and offers the sample data before the first user', () => {
    const steps = nextSteps('my-erp', { 'db:migrate': '', 'db:seed:base': '', 'db:seed': '' }, { port: 55432 }, both).split('\n')
    expect(steps.indexOf('  bun run db:seed:base')).toBe(4)
    expect(steps[5]).toContain('bun run db:seed --scale small')
    expect(steps[6]).toContain('users create')
  })

  it('points at a database of their own without Docker', () => {
    const steps = nextSteps('my-app', {}, { port: 55432 }, { bun: true, docker: false }).split('\n')
    expect(steps[2]).toBe('  # no Docker found: set DATABASE_URL in .env to a Postgres database of yours')
  })

  it('says to install Bun first without it', () => {
    const steps = nextSteps('my-app', {}, own, { bun: false, docker: true })
    expect(steps).toMatch(/^Bun 1\.4 runs the project's scripts: install it first \(https:\/\/bun\.sh\)\.\n\n  cd my-app\n/)
  })
})

describe('databaseNextSteps', () => {
  it('migrates the auth schema in, as the first write to the database, creates a user and serves', () => {
    expect(databaseNextSteps('shop', both)).toBe(
      [
        '  cd shop',
        '  bun run db:migrate     # the first write to the database: the auth schema, and migrations.applied',
        '  bun run protobase users create you@example.com --generate-password',
        "  bun run dev            # prints the app's address, on a port the project keeps",
        '',
      ].join('\n'),
    )
  })

  it('says to install Bun first without it', () => {
    expect(databaseNextSteps('shop', { bun: false, docker: false })).toMatch(/^Bun 1\.4 runs the project's scripts: install it first/)
  })
})
