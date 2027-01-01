// Tests, stories and their fixtures, which may use the workspace's dev dependencies.
const testCode = ['\\.test\\.tsx?$', '\\.stories\\.tsx$', '^packages/[^/]+/tests/', '^packages/layout/src/testing/', '^packages/ui/src/app/testing/', '^packages/server/src/notifications/testing/', '^packages/server/src/assistant/actions/testing/', '^packages/client/src/relay/testing/']
// The CLI refuses mobile.plugins that @protobase/mobile pins, read from its package.json at build time: a manifest, not
// source, and inlined, so installing the CLI never installs Capacitor (packages/cli/src/mobile/pinned-packages.ts).
const mobilePins = '^packages/mobile/package\\.json$'
// `protobase types --setup` reads what @protobase/types types from its tsconfig.json, inlined the same way
// (packages/cli/src/types-setup/types-package.ts).
const typesPreset = '^packages/types/tsconfig\\.json$'

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'schema-runs-anywhere',
      comment: '@protobase/schema imports no other @protobase package.',
      severity: 'error',
      from: { path: '^packages/schema/' },
      to: { path: '^packages/', pathNot: '^packages/schema/' },
    },
    {
      name: 'workflows-stand-alone',
      comment: '@protobase/workflows imports no other @protobase package: the app reaches it through its port.',
      severity: 'error',
      from: { path: '^packages/workflows/' },
      to: { path: '^packages/', pathNot: '^packages/workflows/' },
    },
    {
      name: 'workflow-plugins-public-only',
      comment: 'The built-in workflow plugins import only the public plugin interface, @protobase/workflows/plugin, as a custom plugin must.',
      severity: 'error',
      from: { path: '^packages/workflow-plugins/' },
      to: { path: '^packages/', pathNot: ['^packages/workflow-plugins/', '^packages/workflows/src/plugin/index\\.ts$'] },
    },
    {
      name: 'workflow-plugins-no-network',
      comment: "The built-in workflow plugins send only through the plugin context's fetch, which checks the address it connects to: they import nothing but their own files and the plugin interface, so no Node module (http, net, dns, ...) or HTTP client of their own.",
      severity: 'error',
      // Their unit tests run under the test runner, never in a workflow.
      from: { path: '^packages/workflow-plugins/', pathNot: '\\.test\\.ts$' },
      // postal-mime, which the Gmail plugin parses mail with, has no dependencies, and its modules import only one
      // another, with no fetch, XMLHttpRequest, WebSocket, require, dynamic import or Node module (read at 4.2.0).
      to: { pathNot: ['^packages/workflow-plugins/', '^packages/workflows/src/plugin/index\\.ts$', '^@protobase/workflows/plugin$', '^node_modules/\\.bun/postal-mime@[0-9.]+/node_modules/postal-mime/'] },
    },
    {
      name: 'layout-runs-anywhere',
      comment: '@protobase/layout imports only schema: layouts are built in the config, checked on the server and rendered in the browser.',
      severity: 'error',
      from: { path: '^packages/layout/' },
      to: { path: '^packages/', pathNot: '^packages/(layout|schema)/' },
    },
    {
      name: 'query-server-only',
      comment: '@protobase/query imports only schema.',
      severity: 'error',
      from: { path: '^packages/query/' },
      to: { path: '^packages/', pathNot: '^packages/(query|schema)/' },
    },
    {
      name: 'client-runs-anywhere',
      comment: '@protobase/client imports only schema and layout.',
      severity: 'error',
      from: { path: '^packages/client/' },
      to: { path: '^packages/', pathNot: '^packages/(client|schema|layout)/' },
    },
    {
      name: 'ui-browser-only',
      comment: '@protobase/ui imports only schema, layout, client, workflows and frame (the frame protocol, browser-only and without dependencies), whose check the editor runs: never query, server or cli.',
      severity: 'error',
      from: { path: '^packages/ui/' },
      to: { path: '^packages/', pathNot: '^packages/(ui|schema|layout|client|workflows|frame)/' },
    },
    {
      name: 'server-imports',
      comment: '@protobase/server imports only schema, layout, query, workflows and the built-in workflow plugins.',
      severity: 'error',
      from: { path: '^packages/server/' },
      to: { path: '^packages/', pathNot: '^packages/(server|schema|layout|query|workflows|workflow-plugins)/' },
    },
    {
      name: 'runner-imports',
      comment: '@protobase/runner imports only workflows, whose job contract it shares with the app: it reaches the app over HTTP alone.',
      severity: 'error',
      from: { path: '^packages/runner/' },
      to: { path: '^packages/', pathNot: '^packages/(runner|workflows)/' },
    },
    {
      name: 'config-types-only',
      comment: '@protobase/config runs nothing besides defineConfig: reading a config loads it and the config alone, so it imports types only.',
      severity: 'error',
      from: { path: '^packages/config/src/', pathNot: testCode },
      to: { pathNot: '^packages/config/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'cli-imports',
      comment: '@protobase/cli imports only config, schema, layout, query, server and ui, the workflow plugin interface it hands config bundles as a host module, and the pins in @protobase/mobile\'s package.json and the tsconfig.json of @protobase/types, which its build inlines.',
      severity: 'error',
      from: { path: '^packages/cli/' },
      to: { path: '^packages/', pathNot: ['^packages/(cli|config|schema|layout|query|server|ui)/', '^packages/workflows/src/plugin/index\\.ts$', mobilePins, typesPreset] },
    },
    {
      name: 'packages-through-entry-points',
      comment: 'A package imports another only by its @protobase name, never by a path into its source.',
      severity: 'error',
      from: { path: '^packages/([^/]+)/' },
      // A subpath import (`#name` in a package.json's `imports`) can only name a package or a file of its own package, so
      // one that reaches another package goes through its entry points.
      to: { path: '^packages/', pathNot: ['^packages/$1/', mobilePins, typesPreset], dependencyTypes: ['local'], dependencyTypesNot: ['aliased-subpath-import'] },
    },
    {
      name: 'declared-dependencies',
      comment: 'A package imports only what its package.json lists in dependencies, so it installs and works on its own. The rules above keep its @protobase imports to the ones it lists.',
      severity: 'error',
      // An import through an alias of the package's own `imports` is checked in scripts/boundaries/undeclared-aliases.ts:
      // dependency-cruiser looks the alias itself up among the dependencies.
      // The source bin runs only in this repository, which installs its devDependencies. @protobase/types publishes only
      // declarations, with those of its devDependencies bundled in.
      from: { path: '^packages/', pathNot: [...testCode, '^packages/cli/bin/protobase-source\\.mjs$', '^packages/types/'] },
      to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown', 'npm-dev'], dependencyTypesNot: ['aliased-subpath-import'] },
    },
    {
      name: 'examples-use-entry-points',
      comment: 'Examples, the ERP and the documentation\'s, their tests and the shared test support import @protobase packages by name, never by path.',
      severity: 'error',
      // The tests against Protobase Realtime take its binary from the CLI's resolver, which the CLI does not export.
      from: { path: '^(tests/apps|docs-examples|tests/examples|test-support)/', pathNot: '^test-support/realtime-binary\\.ts$' },
      to: { path: '^packages/', dependencyTypes: ['local'], dependencyTypesNot: ['aliased-workspace'] },
    },
    {
      name: 'client-realtime-on-demand',
      comment: "The supabase-js compatible channels of @protobase/client/realtime stay out of the default client's bundle and the admin app's, its lazy chunks included: neither entry reaches them by any import, static or dynamic, so an app loads them only when its own code imports them.",
      severity: 'error',
      from: { path: ['^packages/client/src/index\\.ts$', '^packages/ui/src/app/main\\.tsx$'] },
      to: { path: '^packages/client/src/realtime/', reachable: true },
    },
    {
      name: 'decrypt-in-reveal-only',
      comment: 'Encrypted fields are decrypted only by their reveal, the audited decryptField of jobs and functions, and the encryption status and apply commands.',
      severity: 'error',
      from: { pathNot: [...testCode, '^packages/server/src/(reveal-service|encryption/decrypt-field|encryption/status|encryption/apply)\\.ts$'] },
      to: { path: '^packages/server/src/encryption/envelope-open\\.ts$' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // The packages' build output and build configs, which are not package code, and the git-ignored types the CLI writes
    // into an app, which name its modules' files by path.
    exclude: { path: ['^packages/[^/]+/dist/', '^tests/apps/[^/]+/\\.protobase/', '^packages/[^/]+/tsdown\\.config\\.ts$'] },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
}
