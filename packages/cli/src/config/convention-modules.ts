/** Files the CLI can load by name from an app or extension. New lookups belong here before they can be used. */
export const conventionModuleFiles = [
  'assistant/tools.ts',
  'audit/queue.ts',
  'auth/authenticate.ts',
  'auth/hooks.ts',
  'auth/mailer.ts',
  'config/roles.ts',
  'hooks/error.ts',
  'mcp/tools.ts',
  'notifications/history-store.ts',
  'notifications/senders.ts',
  'notifications/store.ts',
  'webhooks/owner-roles.ts',
  'workflows/saved-by-roles.ts',
] as const

/** Folders of named convention modules read by the CLI. */
export const conventionModuleFolders = ['derived', 'files', 'hooks', 'jobs', 'workflows/plugins'] as const

export type ConventionFolder = (typeof conventionModuleFolders)[number]
export type ConventionFile = (typeof conventionModuleFiles)[number] | `${ConventionFolder}/${string}.ts`
