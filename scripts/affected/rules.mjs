// Which tests and steps a change affects, beyond what the module graph shows. Vitest finds the tests that import a
// changed module; these rules cover what it cannot see. Paths are globs from the repository's root.

// Files every test or step depends on: a change to one runs everything.
export const runEverything = [
  '**/package.json',
  'bun.lock',
  '**/bunfig.toml',
  '**/tsconfig*.json',
  '**/vitest.config.*',
  '**/vite.config.*',
  '.nvmrc',
  '.github/**',
  'docker-compose.yml',
  // The databases, snapshot recording and setup files the tests run with.
  'test-support/**',
  'scripts/test-db/**',
  // These rules and the scripts that apply them.
  'scripts/affected/**',
  'scripts/affected-*.mjs',
]

// Files that are no module and that no test reads; tests/upgrade/ is the upgrade check's (`upgradeCheck` below), and
// tests/supabase-auth/'s scripts record its recording by hand.
export const readByNoTest = ['**/*.md', '**/*.mdx', '**/LICENSE', '**/.gitignore', '**/.env.example', '.githooks/**', 'docker/**', 'docs/website/**', 'scripts/dom-snapshots/layouts/**', 'scripts/release-speed/config.json', '.coderabbit.yaml', 'tests/upgrade/**', 'tests/supabase-auth/*.sh']

// Tests that always run, whatever changed: the ERP built and served by the CLI, as on Node after the tests.
export const alwaysRun = ['tests/smoke/**']

// What a module uses without importing it, which the module graph cannot see. Each file `from` matches counts as changed
// when one of these changed:
// - `starts`: modules it runs as a process, through what they import. What the command it runs loads or reads by path,
//   such as the admin app `protobase build` bundles, counts only for a test that names it, so a change to the UI runs
//   the tests that build an app and not every test that starts the CLI.
// - `loads`: modules it loads or bundles by path, through what they import and what they use in turn.
// - `reads`: files it reads by path.
// A file that is no module and that no rule reads runs everything.
const cliModuleFiles = ['packages/cli/src/project/admin-app.ts', 'packages/cli/src/build/entry-code.ts', 'packages/cli/src/build/serve-runtime.ts', 'packages/cli/src/dev/run.ts']
const exampleDatabase = (example) => ({ from: [`tests/examples/${example}/**`], reads: [`tests/apps/${example}/db/migrations/**`, `tests/apps/${example}/seed/**`] })

export const edges = [
  // The config bundle's test loads the host modules under Bun and @protobase/documents from disk.
  { from: ['packages/cli/src/build/config-bundle.test.ts'], loads: ['packages/documents/src/pdf.ts', 'packages/cli/src/serve/host-modules.ts'] },
  // The test of when React PDF's renderer loads imports the package's entries in a Bun process of its own.
  { from: ['packages/cli/src/modules/preflight.test.ts'], starts: ['packages/cli/src/modules/preflight.ts'] },
  { from: ['packages/documents/src/pdf/pdf-loading.test.ts'], starts: ['packages/documents/src/index.ts', 'packages/documents/src/server.ts', 'packages/documents/src/pdf.ts'] },
  // The CLI's tests start the CLI from source in the ERP, or in a project beside it.
  { from: ['packages/cli/tests/support/auth-project.ts'], starts: ['packages/cli/bin/protobase-source.mjs', 'tests/apps/erp/protobase.config.ts'], reads: ['tests/apps/erp/**'] },
  // The no-resources test builds and serves a copy of the scratch app, with the admin app it bundles.
  { from: ['packages/cli/tests/doctor/no-resources.integration.test.ts'], loads: cliModuleFiles, reads: ['tests/apps/scratch/**'] },
  // The test of protobase dev on the project's own PostgreSQL serves a copy of the scratch app.
  { from: ['packages/cli/tests/dev/dev-own-postgres.portable.test.ts'], loads: cliModuleFiles, reads: ['tests/apps/scratch/**'] },
  // The doctor's database-free test loads the real-estate app's config and reads its migrations by path.
  { from: ['packages/cli/src/doctor/run-without-database.test.ts'], reads: ['tests/apps/real-estate/**'] },
  // The Supabase move's test imports into a new scratch app and serves it with `protobase dev`, with pg_dump and psql
  // of its own, from a Supabase project it makes from its SQL and the import's fixtures.
  { from: ['tests/supabase-move/client/moved-app.ts'], starts: ['packages/cli/bin/protobase-source.mjs'], loads: cliModuleFiles, reads: ['tests/apps/scratch/**', 'tests/supabase-move/client/project/**', 'tests/supabase-move/client/pg-tools/**'] },
  { from: ['tests/supabase-move/client/source-database.ts'], reads: ['tests/supabase-move/client/source.sql', 'packages/cli/tests/supabase/fixtures/supabase-schema.sql', 'packages/cli/tests/supabase/fixtures/gotrue-users.sql'] },
  // The Supabase Auth test replays what tests/supabase-auth/record.sh recorded.
  { from: ['tests/supabase-auth/recording.ts'], reads: ['tests/supabase-auth/recording/**'] },
  // The dev relay test serves a copy of its chat app and builds the shared users store from the recorded schema.
  { from: ['tests/realtime/dev-relay.postgres.test.ts'], starts: ['packages/cli/bin/protobase-source.mjs'], loads: cliModuleFiles, reads: ['tests/realtime/app/**', 'packages/cli/tests/supabase/fixtures/supabase-schema.sql'] },
  // The tests of the serve runtime start its sources, or in CI the executable scripts/serve-executable compiles from them.
  { from: ['packages/cli/tests/support/serve-runtime.ts'], starts: ['packages/cli/src/serve/main.ts', 'scripts/serve-executable/main.ts'] },
  { from: ['tests/auth/bundle-token.postgres.test.ts'], starts: ['packages/cli/bin/protobase-source.mjs'], loads: cliModuleFiles },
  // The test of the runtime's migrate-release builds a bundle with the CLI and starts the serve runtime on it.
  { from: ['tests/migrations/app-modules.postgres.test.ts'], starts: ['packages/cli/bin/protobase-source.mjs'], loads: cliModuleFiles },
  { from: ['tests/migrations/chat-module.postgres.test.ts'], starts: ['packages/cli/bin/protobase-source.mjs'], loads: ['packages/modules/**/config/**/*.ts', 'packages/modules/index.ts'], reads: ['packages/modules/**/migrations/*.sql'] },
  { from: ['tests/migrations/business-modules-support.ts'], starts: ['packages/cli/bin/protobase-source.mjs'], loads: ['packages/modules/**/config/**/*.ts', 'packages/modules/**/config/**/*.tsx', 'packages/modules/**/hooks/*.ts', 'packages/modules/**/jobs/*.ts', 'packages/modules/index.ts'], reads: ['packages/modules/**/migrations/*.sql'] },
  { from: ['tests/examples/erp/composed.ts'], loads: ['tests/apps/erp/protobase.config.ts', 'tests/apps/erp/config/index.ts', 'packages/modules/**/config/**/*.ts', 'packages/modules/**/config/**/*.tsx', 'packages/modules/index.ts'] },
  { from: ['tests/migrations/chat-module-integrity.postgres.test.ts', 'tests/migrations/forms-module.postgres.test.ts'], reads: ['packages/modules/**/migrations/*.sql'] },
  { from: ['tests/migrations/migrate-release.postgres.test.ts'], starts: ['packages/cli/bin/protobase-source.mjs', 'packages/cli/src/serve/main.ts'], loads: cliModuleFiles },
  // The test that each command exits once done starts the CLI's sources through its own runner, in the ERP.
  { from: ['packages/cli/tests/project/command-exit.integration.test.ts'], starts: ['packages/cli/tests/support/exit-check.mjs', 'tests/apps/erp/protobase.config.ts'], reads: ['tests/apps/erp/**'] },
  // The tests of `protobase run` and of the hand-over start the CLI from source in a project of their own.
  { from: ['packages/cli/tests/run/run-script.integration.test.ts', 'packages/cli/tests/hand-over/hand-over.integration.test.ts'], starts: ['packages/cli/bin/protobase-source.mjs'] },
  // The in-memory runner's test runs it in a Bun process of its own.
  { from: ['packages/cli/tests/runner/runner.integration.test.ts'], starts: ['packages/cli/src/runner.ts'] },
  // The JSON Schema of protobase.config.json is made from the types of every package's sources, read by path, and its
  // test reads the published schema and the ERP's JSON config.
  { from: ['scripts/config-schema/config-schema.ts'], reads: ['packages/*/src/**', 'packages/config/schema.json', 'packages/cli/src/config/runtime-schema.json', 'packages/cli/tests/fixtures/erp-json/**', 'tsconfig.json'] },
  // The test of @protobase/cli/auth runs a script that imports it, in a project beside the ERP.
  { from: ['packages/cli/tests/auth/project-auth.integration.test.ts'], starts: ['packages/cli/src/project-auth.ts'] },
  // Those that build, serve or develop the ERP.
  { from: ['tests/smoke/erp-bundle.test.ts', 'packages/cli/tests/dev/dev.integration.test.ts'], loads: cliModuleFiles },
  // The shell's classes are compiled from @protobase/ui's stylesheet and sources, read by path, against the list the
  // server checks app trees by.
  { from: ['scripts/shell-classes/shell-classes.ts'], reads: ['packages/ui/src/**', 'packages/layout/src/shell-classes.json'] },
  // A frame's bundle is compiled with the app's components and tokens, from a fixture read by path.
  { from: ['packages/cli/src/frames/bundle-frame.test.ts'], reads: ['packages/cli/tests/fixtures/ui-frame/**', 'packages/ui/src/**'] },
  // The frame's theme names every token of the app's stylesheet, read by path.
  { from: ['packages/ui/src/app/frames/frame-theme.test.ts'], reads: ['packages/ui/src/tokens.css'] },
  // The admin API of every example, built with its own auth.
  { from: ['packages/cli/src/project/examples-admin.test.ts'], loads: ['tests/apps/*/protobase.config.ts'] },
  // Every example served on its own migrations, with the resources its config/ holds.
  { from: ['packages/cli/tests/project/examples-schema.integration.test.ts'], loads: ['tests/apps/*/protobase.config.ts'], reads: ['tests/apps/*/config/**', 'tests/apps/*/db/migrations/**'] },
  // The admin app, found by @protobase/ui's path, which a build bundles and checks a theme against, and whose texts the
  // dev server's test (packages/cli/src/dev/app-server.test.ts) asks for.
  { from: ['packages/cli/src/project/admin-app.ts'], loads: ['packages/ui/src/app/main.tsx'], reads: ['packages/ui/**'] },
  // Modules the CLI loads by path (module-file.ts).
  { from: ['packages/cli/src/build/entry-code.ts'], loads: ['packages/cli/src/project/convention.ts'] },
  { from: ['packages/cli/src/build/serve-runtime.ts'], loads: ['packages/cli/src/serve/main.ts'] },
  { from: ['packages/cli/src/run/run-script.ts'], loads: ['packages/cli/src/run/preload.ts'] },
  { from: ['packages/cli/src/dev/api-child.ts'], starts: ['packages/cli/src/dev/api-process.ts'] },
  { from: ['packages/cli/src/dev/api-process.ts'], loads: ['packages/cli/src/dev/entry.ts', 'packages/cli/src/dev/api-support.ts'] },
  // A deploy bundle copies the @protobase packages.
  { from: ['packages/cli/src/build/packages/copy-packages.ts'], reads: ['packages/**'] },
  // The UI's tests of its stylesheet and page.
  { from: ['packages/ui/src/tokens.test.ts'], reads: ['packages/ui/src/tokens.css'] },
  // The mobile app's page scripts are no modules: their test reads them, and the native contract's test hashes them.
  { from: ['packages/mobile/page-script-tests/protobase-push-provider.test.ts'], reads: ['packages/mobile/page-scripts/assets/public/protobase-push-provider.js'] },
  { from: ['packages/cli/src/mobile/pinned-packages.test.ts'], reads: ['packages/mobile/page-scripts/**'] },
  { from: ['scripts/plugin-network/find-network.test.ts'], reads: ['scripts/plugin-network/fixtures/**'] },
  { from: ['scripts/org-scope-lint/find-raw-tables.test.ts', 'scripts/org-scope-lint/count-opt-outs.test.ts'], reads: ['scripts/org-scope-lint/fixtures/**'] },
  { from: ['packages/ui/src/app/index-html.test.ts'], reads: ['packages/ui/src/app/index.html', 'packages/ui/src/tokens.css'] },
  { from: ['packages/ui/src/theme/theme-preference.test.ts'], reads: ['packages/ui/src/app/index.html'] },
  { from: ['packages/ui/src/app/start-screen-watch.test.ts'], reads: ['packages/ui/src/app/index.html'] },
  // The fake OAuth provider of the connection tests answers from a provider's recorded answers, read by path.
  { from: ['packages/server/src/better-auth/connections/testing/snapshots.ts'], reads: ['packages/server/src/better-auth/connections/testing/snapshots/**'] },
  // The leak scan of the committed Google recordings reads them by path; the Gmail fake's are under test-support/.
  { from: ['scripts/google-recording/snapshot-files.test.ts'], reads: ['packages/server/src/better-auth/connections/testing/snapshots/google/**'] },
  // The APNs sender's replay test and the leak scan read APNs's recorded answers by path.
  { from: ['packages/server/src/notifications/apns/apns-recording.test.ts', 'scripts/apns-recording/snapshot-files.test.ts'], reads: ['packages/server/src/notifications/apns/snapshots/**'] },
  // The APNs stand-in of the sender's tests serves TLS with a certificate read by path.
  { from: ['packages/server/src/notifications/testing/apns-service.ts'], reads: ['packages/server/src/notifications/testing/self-signed.*'] },
  // The FCM sender's tests answer from the recorded token endpoint and FCM answers, read by path.
  { from: ['packages/server/src/notifications/fcm/testing/recordings.ts'], reads: ['packages/server/src/notifications/fcm/testing/recordings/**'] },
  // The change capture's frozen steps are compared with what it wrote before it had them.
  { from: ['packages/server/src/changes/changes-module.test.ts'], reads: ['packages/server/src/changes/steps/written-before-steps.sql'] },
  // The other schema modules' steps are compared with what their migrations wrote before they had them.
  { from: ['packages/server/src/schema-modules/written-before-steps.test.ts'], reads: ['packages/server/src/**/written-before-steps.sql'] },
  // The examples' tests run on a clone of a template database, migrated and seeded from the example.
  exampleDatabase('erp'),
  exampleDatabase('real-estate'),
  exampleDatabase('property-portal'),
  // The snapshot tests replay the recording next to them.
  { from: ['packages/*/tests/**/*.test.ts', 'tests/**/*.test.ts'], reads: ['**/*.sql.json'] },
  // The sample invoice's pixels are compared with the recorded pages.
  { from: ['packages/documents/tests/sample-invoice.test.ts'], reads: ['packages/documents/tests/sample-invoice/*.png'] },
  // The browser clients the e2e tests bundle.
  { from: ['tests/e2e/support/bundle-client.ts'], loads: ['tests/e2e/support/browser-client.ts', 'tests/e2e/support/sources-client.ts'] },
  // The calls' contract bundles its members' pages by path.
  { from: ['tests/calls/support/call-browsers.ts'], loads: ['tests/calls/support/call-page.ts', 'packages/ui/src/calls/testing/call-view-page.tsx'] },
  // The presets test packs and installs the workspace's @protobase packages on copies of the five preset examples.
  { from: ['packages/presets/tests/presets.integration.test.ts'], reads: ['packages/**', 'tests/apps/{automations,erp,property-portal,real-estate,scratch}/**'] },
  { from: ['scripts/shell-release/shell-release.ts'], reads: ['scripts/shell-release/public-key.pem'] },
  // The release scripts the release tests run, and the serve runtime's Dockerfile whose labels one reads.
  { from: ['tests/release/release.test.ts'], starts: ['scripts/release.mjs'] },
  { from: ['tests/release/publish-pack.test.ts'], starts: ['scripts/publish.mjs'] },
  { from: ['tests/release/sheets-entry.test.ts'], reads: ['packages/{schema,ui}/tsdown.config.ts', 'packages/{schema,ui}/src/**', 'scripts/library-build.ts'] },
  { from: ['scripts/publish.mjs'], starts: ['packages/create-protobase/build-lock.mjs', 'tests/create-app/packed.mjs'] },
  { from: ['tests/create-app/packed.mjs'], starts: ['packages/create-protobase/bin/create-protobase.mjs', 'tests/create-app/loaded-files.mjs'], loads: cliModuleFiles, reads: ['tests/create-app/fixture/**'] },
  { from: ['tests/create-app/check-libraries.mjs'], starts: ['tests/create-app/library-imports.mjs', 'packages/cli/bin/protobase.mjs'], reads: ['packages/*/tsdown.config.ts', 'scripts/library-build.ts', 'scripts/bundled-licenses.ts'] },
  { from: ['tests/release/image-labels.test.ts'], reads: ['docker/protobase/Dockerfile'] },
  // The deploy guide's template and every docs page's published ports, which the self-hosted template test reads.
  { from: ['tests/docs/self-hosted-template.test.ts'], reads: ['docs/website/src/content/docs/**'] },
  // The modules page lists every module the packages publish.
  { from: ['scripts/docs-agent-files/modules.test.ts'], reads: ['packages/*/package.json'] },
  // The API reference check, TypeDoc on the schema's entry point with the website's options and link plugin.
  { from: ['tests/docs/api-check.test.ts'], loads: ['packages/schema/src/index.ts', 'docs/website/typedoc-doc-pages.mjs'], reads: ['docs/website/typedoc*.json'] },
]

// The documentation site and Storybook, which `bun run docs:build` builds and the play tests, layout snapshots and
// `bun run docs:check` check: the stories and what they import, the stylesheets, whose own imports the module graph
// does not show, the schema API reference, the site's pages and the example code they show, the protobase skill it serves, and the scripts that check them.
export const site = {
  // The stories CI plays that the published Storybook leaves out, in a folder of their own
  loads: ['packages/*/src/**/*.stories.tsx', 'packages/ui/internal-stories/*.stories.tsx', '.storybook/*', 'packages/schema/src/index.ts'],
  reads: ['packages/**/*.css', 'docs/website/**', 'docs-examples/**', 'packages/modules/package.json', 'packages/modules/modules/orders/config/orders/ui.ts', 'tests/apps/erp/config/**', 'scripts/dom-snapshots/**', 'scripts/a11y-tree/**', 'scripts/lib/**', 'scripts/{play-tests,dom-snapshots,a11y-tree,check-docs,static-server}.mjs', 'scripts/docs-agent-files.ts', 'scripts/docs-agent-files/**', 'scripts/{protobase-skill,skill-links}.ts', 'packages/cli/skills/protobase/**'],
}

// The upgrade check (tests/upgrade/upgrade.sh, scripts/affected-upgrade.mjs): the CLI it runs from source, through what
// it imports, the executable it serves the app with, through the sources it is compiled from, and the app it upgrades,
// whose config the CLI loads.
export const upgradeCheck = {
  starts: ['packages/cli/bin/protobase-source.mjs', 'scripts/serve-executable/main.ts', 'tests/upgrade/app/protobase.config.ts', 'tests/upgrade/app/config/index.ts'],
  reads: ['tests/upgrade/**'],
}

// What the Postgres suite (`bun run test:postgres`, tests/postgres) checks that the snapshot recordings cannot show, so
// a change to it runs the suite even when the recordings come out unchanged: migrations and seeds (the examples' and the
// schemas the server migrates), the jobs runner, change delivery (capture, outbox, webhooks), the runtime's pools and
// query limits, and the suite with what it runs. The database and pooler setup (the service images in ci.yml, docker-compose.yml, scripts/test-db/) is in
// `runEverything`, which runs it too. Any other change runs it only when its recordings differ
// (scripts/affected-postgres.mjs).
export const postgresSuite = [
  'tests/apps/*/db/**',
  'tests/apps/*/seed/**',
  'packages/server/src/jobs/**',
  'packages/server/src/changes/**',
  'packages/server/src/webhooks/**',
  'packages/server/src/better-auth/auth-schema.ts',
  'packages/server/src/better-auth/store/**',
  'packages/server/src/comments/comments-sql.ts',
  'packages/server/src/{app-pool,background-work,statement-timeout}.ts',
  'packages/cli/src/project/{pg-db,background-gate,long-connect,pool-wait}.ts',
  'packages/cli/tests/serve/long-queries-scenarios.ts',
  // The suite's scale tests: reads by an index past more rows than a recording holds, of the auth store, a storage
  // folder and a reorder under a unique index.
  'packages/server/src/better-auth/{organizations,mcp}/**',
  'packages/server/src/better-auth/passkey-plugin.ts',
  'packages/server/src/{comments/comment-users,history/actor-names,workflows/connections/connection-accounts}.ts',
  'packages/server/src/storage/{list-sql,storage-db}.ts',
  'packages/server/src/batch/reorder.ts',
  'tests/postgres/**',
  // The database's broadcasts as logical messages, which the suite reads from a slot, beside an import's realtime schema.
  'packages/server/src/realtime/broadcasts-*.ts',
  'packages/cli/src/supabase/realtime-schema.ts',
  // The realtime channels against a real relay and changes service, and the releases of those the suite runs.
  'packages/client/src/{realtime,relay}/**',
  'packages/server/src/live/token/**',
  'packages/server/src/relay/{supabase-*,join-key,relay-commands,ticket,ticket-route}.ts',
  // An app without sign-in, whose visitors follow their live lists over the relay.
  'packages/server/src/relay/{realtime-channels,relay-runtime,session-end}.ts',
  // A release that changes the config, whose migrate ends the live tokens given under the config before.
  'packages/server/src/live/access/**',
  'packages/cli/src/migration/rotate-live-access.ts',
  // A personal access token's change feed, ended by the triggers its revoke or ban fires.
  'packages/server/src/relay/{access-tokens-sql,session-revocations-sql}.ts',
  // Live queries and notices after a channel or organization membership changes.
  'packages/server/src/relay/{member-revocations-sql,organization-*,members-sql,change-commands,relay-jobs,relay-targets,relay-models,relay-module}.ts',
  'packages/server/src/changes/outbox.ts',
  'packages/server/src/rest/live/**',
  'packages/cli/src/dev/realtime-release.json',
  'test-support/changes-binary.ts',
  'tests/jobs/**',
  'tests/changes/{delivery-*,capture-scenarios}.ts',
  'tests/changes/receiver.ts',
  'tests/examples/erp/{erp-models,kysely-postgres-js,reachable}.ts',
]

// What the older-code job (scripts/affected-older-code.mjs) checks against the previous release's tests: the sign-in
// store's and the schema modules' steps, the parts `protobase migration` writes from them, and the migration files, a
// hand-written one that retires a column among them, with the scripts that run it.
export const olderCode = [
  'packages/server/src/{better-auth/store,jobs/steps,changes/steps}/**',
  'packages/server/src/better-auth/auth-schema.ts',
  'packages/cli/src/migration/**',
  '**/db/migrations/**',
  'scripts/older-code/**',
]

// What the snapshot tests' recordings (`bun run test:record`, `*.sql.json`) are made from, which CI records again when a
// file of it changed: the SQL the server and the query layer issue, with the jobs, changes and auth schemas in it, and
// the migrations the Supabase import writes, the tests with their recordings, and the Postgres setup. A file every test
// depends on, such as test-support/, the Postgres service image in ci.yml, docker-compose.yml or scripts/test-db/,
// records them too.
export const snapshotRecording = [
  'packages/server/src/**',
  'packages/query/src/**',
  'packages/cli/src/supabase/**',
  'packages/*/tests/**',
  'tests/{ai,changes,comments,import,roles}/**',
  'tests/apps/*/db/migrations/**',
  'tests/apps/*/seed/**',
]

// The Android plugin's JVM unit tests (packages/mobile/android/jvm-tests.sh): its Java sources and tests.
export const mobileAndroid = ['packages/mobile/android/**']

// The iOS plugin's Swift unit tests (packages/mobile/ios-tests/): its Swift package, sources, tests and page scripts.
export const mobileIos = ['packages/mobile/Package.swift', 'packages/mobile/ios/**', 'packages/mobile/ios-tests/**', 'packages/mobile/page-scripts/**']
