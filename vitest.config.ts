import { randomBytes } from 'node:crypto'
import { configDefaults, defineConfig } from 'vitest/config'
import { runEnvironment } from './scripts/test-db/templates'

// Each integration run clones its own databases from the test templates (`bun run test:db`), named after this id, and
// drops them afterwards; DATABASE_URL points each project at its clone, never at a developer database.
const runId = randomBytes(4).toString('hex')
const testDatabase = 'scripts/test-db/global-setup.ts'
// Unit tests sit next to the code; tests that start a database, a subprocess or the network live in each package's
// tests/, and the examples' in tests/examples. Everything in the mobile app's page-scripts folder ships in the app, so
// their tests sit beside it, in packages/mobile/page-script-tests.
const unit = ['packages/*/src/**/*.test.{ts,tsx}', 'packages/modules/*.test.ts', 'packages/mobile/page-script-tests/**/*.test.ts', 'commitlint.branch.config.test.ts', 'scripts/release-speed/**/*.test.ts', 'scripts/db/**/*.test.ts', 'scripts/release-commits.test.ts', 'scripts/affected/**/*.test.ts', 'scripts/ci/**/*.test.ts', 'scripts/older-code/**/*.test.ts', 'scripts/release-lint/**/*.test.ts', 'scripts/config-schema/**/*.test.ts', 'scripts/shell-classes/**/*.test.ts', 'scripts/publish/**/*.test.ts', 'scripts/shell-release/**/*.test.ts', 'scripts/play-tests/**/*.test.ts', 'scripts/a11y-tree/**/*.test.ts', 'scripts/docs-agent-files/**/*.test.ts', 'scripts/boundaries/**/*.test.ts', 'scripts/plugin-network/**/*.test.ts', 'scripts/org-scope-lint/**/*.test.ts', 'scripts/google-recording/**/*.test.ts', 'scripts/apns-recording/**/*.test.ts', 'scripts/fcm-recording/**/*.test.ts', 'docs-examples/**/*.test.ts', 'tests/apps/*/{config,jobs,hooks,emails,seed,map}/**/*.test.ts']
// Unit tests share one module registry per worker (`isolate: false`), which saves most of their time. These replace a
// module with `vi.mock`, change a global, the environment or the console without always putting it back, or send the
// process signals that a handler another file loaded would act on, so each runs in a registry of its own (project
// `unit-isolated`); a new unit test that does any of these belongs here.
const mocking = [
  'packages/frame/src/frame-client.test.ts',
  'docs-examples/email.test.ts',
  'docs-examples/events/subscriptions.test.ts',
  'docs-examples/forms/forms.test.ts',
  'docs-examples/functions.test.ts',
  'packages/cli/src/build/bun-build.test.ts',
  'packages/cli/src/db/command-database.test.ts',
  'packages/cli/src/dev/dev-database.test.ts',
  'packages/cli/src/dev/dev-relay.test.ts',
  'packages/cli/src/dev/realtime-binary.test.ts',
  'packages/cli/src/doctor/run-without-database.test.ts',
  'packages/cli/src/main-doctor.test.ts',
  'packages/cli/src/migration/migrate-command.test.ts',
  'packages/cli/src/mobile/build.test.ts',
  'packages/cli/src/mobile/child-process.test.ts',
  'packages/cli/src/mobile/live-dev.test.ts',
  'packages/cli/src/mobile/run.test.ts',
  'packages/cli/src/project/examples-admin.test.ts',
  'packages/cli/src/project/project-admin.test.ts',
  'packages/cli/src/runner.test.ts',
  'packages/cli/src/serve/crash-reports.test.ts',
  'packages/cli/src/serve/lifecycle.test.ts',
  'packages/cli/src/serve/signals.test.ts',
  'packages/cli/src/supabase/register.test.ts',
  'packages/cli/src/supabase/functions/samples.test.ts',
  'packages/client/src/authorize-device.test.ts',
  'packages/client/src/sign-in-flows.test.ts',
  'packages/documents/src/render/font-faces.test.ts',
  'packages/server/src/better-auth/authenticator.test.ts',
  'packages/server/src/bridges/tcp-bridge.test.ts',
  'packages/server/src/dropped-connections.test.ts',
  'packages/server/src/files/providers.test.ts',
  'packages/server/src/files/store-file.test.ts',
  'packages/server/src/functions/records.test.ts',
  'packages/server/src/functions/require-env.test.ts',
  'packages/server/src/mail/define-email.test.ts',
  'packages/server/src/mail/smtp-mailer.test.ts',
  'packages/server/src/mcp/mcp-actions.test.ts',
  'packages/server/src/mcp/mcp-server.test.ts',
  'packages/server/src/notifications/senders-of-connect.test.ts',
  'packages/server/src/secrets/web-only.test.ts',
  'packages/server/src/workflows/workflow-trace-route.test.ts',
  'packages/ui/src/app/dialogs/flow-dialog-report.test.tsx',
  'packages/ui/src/app/dialogs/flow-dialog-resume.test.tsx',
  'packages/ui/src/app/dialogs/flow-report.test.ts',
  'packages/ui/src/app/frames/frame-actions.test.tsx',
  'packages/ui/src/app/error-reporting.test.ts',
  'packages/ui/src/app/field-types/workflow-status/status-reason.test.ts',
  'packages/ui/src/app/field-types/workflow/use-layout.test.ts',
  'packages/ui/src/app/pages/action-href.test.ts',
  'packages/ui/src/app/relation-scan.test.tsx',
  'packages/ui/src/app/searches/use-save-search-actions.test.ts',
  'packages/ui/src/calls/use-call-session.test.tsx',
  'packages/ui/src/locale/load-texts.test.tsx',
  'packages/ui/src/people/use-members.test.ts',
  'packages/ui/src/scan/code-reader.test.ts',
  'packages/ui/src/scan/scan-dialog.test.tsx',
  'packages/workflows/src/run/runner.test.ts',
  'packages/ui/src/app/file-viewers/built-in-viewers.test.tsx',
  'packages/ui/src/app/pages/blocks/refresh-ends.test.tsx',
  'packages/ui/src/app/pages/flow-failures.test.tsx',
  'packages/ui/src/app/session-recording/session-recording.posthog.test.ts',
]
// Database, subprocess and build tests, and the release and docs scripts': `bun run test:integration`.
const integration = ['packages/cli/tests/**/*.integration.test.ts', 'packages/client/tests/**/*.relay.test.ts', 'packages/cli/tests/build/deploy-bundle.test.ts', 'tests/release/**/*.test.ts', 'tests/docs/**/*.test.ts']
// The glue between packages: snapshot tests in `bun run test`, and real-Postgres tests with the integration tests.
const glue = 'tests/{ai,changes,comments,import,jobs,notifications,roles}/**/*.test.ts'
// The real-Postgres tests (`*.postgres.test.ts`), each on a clone of a test template (test-support/postgres-database.ts):
// what a recording cannot replay, such as workers that poll and retry on real timers, the server's transaction ids that
// the changes outbox holds, which differ on every recording, and image placeholders, which libvips computes a little
// differently on each CPU architecture.
const realPostgres = ['packages/*/tests/**/*.postgres.test.ts', 'tests/{auth,changes,channels,jobs,migrations,realtime,roles,sync,workflows}/**/*.postgres.test.ts']
// The CLI building and serving the ERP on the runtime that runs Vitest, Bun or Node: `bun run test:smoke` and
// `node --run test:smoke`.
const smoke = ['tests/smoke/**/*.test.ts']
// What a deployed app runs, the serve runtime and its commands: with the smoke test, project `integration-serve`, which
// CI runs on the executable the image runs, compiled once per run (packages/cli/tests/support/serve-runtime.ts).
const serveRuntime = ['packages/cli/tests/serve/start-failure.integration.test.ts', 'packages/cli/tests/serve/migrate-command.integration.test.ts', 'tests/auth/bundle-token.postgres.test.ts', 'tests/migrations/migrate-release.postgres.test.ts']
// Real Postgres beyond what every push needs: the ERP's medium seed and the planner's statistics on its million rows,
// reads by an index past more rows than a recording holds, and the job queue and event delivery through PgBouncer.
// `bun run test:postgres`, after `bun run test:db postgres`; CI runs it when SQL or the Postgres setup changes, and
// weekly.
const postgresSuite = ['tests/postgres/**/*.test.ts']
// The presets written out and installed with bun from npm, migrated on a tenant-style role: `bun run test:presets`.
const presets = ['packages/presets/tests/**/*.test.ts']
// `protobase dev` on the project's own PostgreSQL, the real binaries it downloads, which refuse to run as root:
// `bun run test:portable-postgres`, in a CI job on the runner's own user.
const portablePostgres = ['packages/cli/tests/**/*.portable.test.ts']
// Snapshot tests: replaying SQL recorded from real Postgres (test-support/sql-snapshot.ts), in `bun run test` without a
// database. `bun run test:record` runs them on Postgres instead and rewrites the recordings.
const recordSnapshots = process.env.SQL_SNAPSHOT === 'record'
const databaseTests = ['packages/*/tests/**/*.test.ts', glue]
// Like `mocking` for unit tests, snapshot tests that replace a module or change a global run in a registry of their own,
// and so do those that create a Better Auth instance: its rate limits live in one map per module registry, which the
// fixed clock never empties, so they would carry over from file to file.
const snapshotIsolated = [
  'packages/cli/tests/supabase/supabase-users.test.ts',
  'packages/server/src/better-auth/connections/connect-callback.test.ts',
  'packages/server/src/better-auth/connections/disconnect.test.ts',
  'packages/server/src/better-auth/connections/release-user-connections.test.ts',
  'packages/server/src/better-auth/connections/unlink-guard.test.ts',
  'packages/server/src/better-auth/host-cookies.test.ts',
  'packages/server/tests/account-change-confirmation.test.ts',
  'packages/server/tests/admin-users.test.ts',
  'packages/server/tests/app-invitations.test.ts',
  'packages/server/tests/app-tokens.test.ts',
  'packages/server/tests/auth-existing-users.test.ts',
  'packages/server/tests/auth-rate-limit.test.ts',
  'packages/server/tests/auth-store-hidden.test.ts',
  'packages/server/tests/better-auth.test.ts',
  'packages/server/tests/confirmation-code.test.ts',
  'packages/server/tests/consent-records.test.ts',
  'packages/server/tests/cors.test.ts',
  'packages/server/tests/encrypted.test.ts',
  'packages/server/tests/first-factor-confirmation.test.ts',
  'packages/server/tests/leaked-passwords.test.ts',
  'packages/server/tests/live-sessions.test.ts',
  'packages/server/tests/locked-accounts.test.ts',
  'packages/server/tests/gotrue-clients.test.ts',
  'packages/server/tests/gotrue-provider-sign-in.test.ts',
  'packages/server/tests/meta.test.ts',
  'packages/server/tests/mail-sender-verification-reports.test.ts',
  'packages/server/tests/mail-sender-verifications.test.ts',
  'packages/server/tests/mail-senders.test.ts',
  'packages/server/tests/many-users.test.ts',
  'packages/server/tests/personal-mail-no-provider.test.ts',
  'packages/server/tests/mcp-actions.test.ts',
  'packages/server/tests/mcp-addresses.test.ts',
  'packages/server/tests/mcp-app-instructions.test.ts',
  'packages/server/tests/mcp-comments.test.ts',
  'packages/server/tests/mcp-endpoint.test.ts',
  'packages/server/tests/mcp-oauth.test.ts',
  'packages/server/tests/mobile-sign-in.test.ts',
  'packages/server/tests/oauth-api.test.ts',
  'packages/server/tests/oauth-issuer.test.ts',
  'packages/server/tests/oauth-identity-grants.test.ts',
  'packages/server/tests/oauth-operator-grants.test.ts',
  'packages/server/tests/oauth-registration-changes.test.ts',
  'packages/server/tests/oauth-mcp-grants.test.ts',
  'packages/server/tests/oauth-document-grants.test.ts',
  'packages/server/tests/oauth-session-consent.test.ts',
  'packages/server/tests/oauth-connect-section.test.ts',
  'packages/server/tests/oauth-client-consent.test.ts',
  'packages/server/tests/oauth-renewal.test.ts',
  'packages/server/tests/oauth-disconnect.test.ts',
  'packages/server/tests/oauth-live-apps.test.ts',
  'packages/server/tests/oauth-mcp-only.test.ts',
  'packages/server/tests/oauth-authorization.test.ts',
  'packages/server/tests/prepare.test.ts',
  'packages/server/tests/notifications-auth-browser.test.ts',
  'packages/server/tests/notifications-auth-device-store.test.ts',
  'packages/server/tests/notifications-auth-history.test.ts',
  'packages/server/tests/notifications-auth.test.ts',
  'packages/server/tests/notifications-session-ban.test.ts',
  'packages/server/tests/notifications-session-lapsed.test.ts',
  'packages/server/tests/notifications-session-register.test.ts',
  'packages/server/tests/notifications-session-revoke.test.ts',
  'packages/server/tests/notifications-session-revoke-others.test.ts',
  'packages/server/tests/notifications-session-shared-token.test.ts',
  'packages/server/tests/organization-invitations.test.ts',
  'packages/server/tests/organization-invite-many.test.ts',
  'packages/server/tests/organization-members-leaving.test.ts',
  'packages/server/tests/organization-members.test.ts',
  'packages/server/tests/organization-own-invitations.test.ts',
  'packages/server/tests/organization-switch.test.ts',
  'packages/server/tests/organization-tokens.test.ts',
  'packages/server/tests/organization-tables-rest.test.ts',
  'packages/server/tests/organizations-off-after-on.test.ts',
  'packages/server/tests/organizations.test.ts',
  'packages/server/tests/origins.test.ts',
  'packages/server/tests/passkey-domains.test.ts',
  'packages/server/tests/personal-access-tokens.test.ts',
  'packages/server/tests/password-reset.integration.test.ts',
  'packages/server/tests/password-reset.test.ts',
  'packages/server/tests/platform-sign-in.integration.test.ts',
  'packages/server/tests/platform-token-sign-in.test.ts',
  'packages/server/tests/platform-token-only-sign-in.test.ts',
  'packages/server/tests/platform-sign-in-providers.test.ts',
  'packages/server/tests/platform-device-accounts.test.ts',
  'packages/server/tests/openid-provider.test.ts',
  'packages/server/tests/openid-token-exchange.test.ts',
  'packages/server/tests/openid-grant-subject.test.ts',
  'packages/server/tests/openid-token-exchange-refusals.test.ts',
  'packages/server/tests/openid-token-exchange-audiences.test.ts',
  'packages/server/tests/openid-declared-clients.test.ts',
  'packages/server/tests/openid-session-ids.test.ts',
  'packages/server/tests/platform-backchannel-logout.test.ts',
  'packages/server/tests/platform-backchannel-logout-sign-ins.test.ts',
  'packages/server/tests/platform-token-sign-in-sessions.test.ts',
  'packages/server/tests/provider-second-step.test.ts',
  'packages/server/tests/plugins.test.ts',
  'packages/server/tests/session-token-answers.test.ts',
  'packages/server/tests/sign-in-codes.integration.test.ts',
  'packages/server/tests/sign-in-policy.test.ts',
  'packages/server/tests/sign-up.test.ts',
  'packages/server/tests/sign-up-email-only.test.ts',
  'packages/server/tests/sign-up-invitations.test.ts',
  'packages/server/tests/signing-keys.test.ts',
  'packages/server/tests/social-sign-in.test.ts',
  'packages/server/tests/sources.test.ts',
  'packages/server/tests/staff-sign-in.integration.test.ts',
  'packages/server/tests/strong-sign-in-auth.test.ts',
  'packages/server/tests/support/fake-oidc-provider.test.ts',
  'packages/server/tests/two-factor-confirmation.test.ts',
  'packages/server/tests/webhook-table.test.ts',
]
const snapshotProject = (name: string, include: string[], exclude: string[], isolate: boolean) => ({
  extends: true,
  test: {
    name,
    include,
    exclude: [...configDefaults.exclude, ...integration, ...presets, ...portablePostgres, ...realPostgres, ...exclude],
    // Replay connects to nothing, so a test that reaches for a database fails as a unit test does.
    setupFiles: [...(recordSnapshots ? [] : ['test-support/no-database.setup.ts']), 'test-support/sql-snapshot/setup.ts', 'packages/ui/src/locale/all-texts.setup.ts'],
    globalSetup: ['test-support/sql-snapshot/global-setup.ts'],
    isolate,
    env: { TZ: 'UTC' },
    // Recording waits on Postgres, on a CI runner that shares its cores and disks with others: cloning or dropping a
    // database alone can take a minute while another job writes a lot.
    ...(recordSnapshots && { maxWorkers: integrationWorkers, testTimeout: 60_000, hookTimeout: 120_000 }),
  },
})
// Chromium against an app served over TLS on more than one hostname, on clones of the test templates:
// `bun run test:e2e`.
const e2e = ['tests/e2e/**/*.test.ts']
// Subprocesses and Postgres connections, so fewer files at once than the default. With other projects in the same run
// (an example's `bun run test`), they go after them: Vitest runs projects of different maxWorkers in separate groups.
const integrationWorkers = 4
const integrationGroup = { groupOrder: 1 }

export default defineConfig({
  test: {
    environment: 'node',
    passWithNoTests: true,
    // Better Auth through Vitest, so the snapshot setup's node:crypto reaches its password hashing on Bun as well
    // (test-support/sql-snapshot/setup.ts). A project's own setting goes unused when projects share a run.
    server: { deps: { inline: [/better-auth/] } },
    projects: [
      {
        // `bun run test:unit` runs this and unit-isolated: only the tests next to the code; starting a Postgres client
        // there throws.
        extends: true,
        test: {
          name: 'unit',
          include: unit,
          exclude: [...configDefaults.exclude, ...mocking, ...snapshotIsolated],
          setupFiles: ['test-support/bun-runtime.setup.ts', 'test-support/no-database.setup.ts', 'packages/ui/src/locale/all-texts.setup.ts'],
          isolate: false,
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-isolated',
          include: mocking,
          setupFiles: ['test-support/bun-runtime.setup.ts', 'test-support/no-database.setup.ts', 'packages/ui/src/locale/all-texts.setup.ts'],
        },
      },
      snapshotProject('snapshot', databaseTests, snapshotIsolated, false),
      snapshotProject('snapshot-isolated', snapshotIsolated, [], true),
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/examples/erp/**/*.test.ts', ...integration, ...realPostgres],
          exclude: [...configDefaults.exclude, ...serveRuntime],
          globalSetup: [testDatabase],
          env: runEnvironment('erp', runId),
          maxWorkers: integrationWorkers,
          sequence: integrationGroup,
        },
      },
      {
        extends: true,
        test: {
          name: 'integration-serve',
          include: [...smoke, ...serveRuntime],
          globalSetup: [testDatabase],
          env: runEnvironment('erp', `${runId}_serve`),
          maxWorkers: integrationWorkers,
          sequence: integrationGroup,
        },
      },
      {
        extends: true,
        test: {
          name: 'integration-real-estate',
          include: ['tests/examples/real-estate/**/*.test.ts'],
          globalSetup: [testDatabase],
          env: runEnvironment('realEstate', runId),
          maxWorkers: integrationWorkers,
          sequence: integrationGroup,
        },
      },
      {
        extends: true,
        test: {
          name: 'integration-property-portal',
          include: ['tests/examples/property-portal/**/*.test.ts'],
          globalSetup: [testDatabase],
          env: runEnvironment('propertyPortal', runId),
          maxWorkers: integrationWorkers,
          sequence: integrationGroup,
        },
      },
      {
        extends: true,
        test: {
          name: 'postgres',
          include: postgresSuite,
          globalSetup: [testDatabase],
          env: runEnvironment('erpMedium', runId),
          maxWorkers: integrationWorkers,
          sequence: integrationGroup,
        },
      },
      {
        // A Supabase project moved by the real import and served to supabase-js, on Supabase's Postgres image and the
        // tests' Postgres: `bun run test:supabase-move` (tests/supabase-move/client/client.test.ts).
        extends: true,
        test: {
          name: 'supabase-move',
          include: ['tests/supabase-move/client/**/*.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 300_000,
        },
      },
      {
        // A project made by `npm create protobase` on a Supabase database it shares with Supabase Auth, both replayed on
        // the tests' Postgres from tests/supabase-auth/recording/: `bun run test:supabase-auth`.
        extends: true,
        test: {
          name: 'supabase-auth',
          include: ['tests/supabase-auth/**/*.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 300_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          include: e2e,
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
      {
        // The calls' contract with their two plugins: members in Chromium and Firefox in calls on records, kept on a clone
        // of a Postgres test template, through a function's socket, peer to peer and against the LiveKit server
        // `bun run calls:up` starts: `bun run test:calls`, after `bun run test:db`.
        extends: true,
        test: {
          name: 'calls',
          include: ['tests/calls/**/*.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'portable-postgres',
          include: portablePostgres,
        },
      },
      {
        extends: true,
        test: {
          name: 'presets',
          include: presets,
          testTimeout: 300_000,
          hookTimeout: 300_000,
        },
      },
    ],
  },
})
