import type { Command } from 'commander'

export type TokenOptions = { ttl: string; role?: string; client?: string; organization?: string; verifiedOnly?: boolean }

/** The arguments shared by the source CLI and the bundle runtime. */
export const tokenOptions = (command: Command) => command
  .description('Print a bearer token (JWT) for an existing user')
  .argument('<email>')
  .option('--role <role>', 'role to use (asks in a terminal when several are available)')
  .option('--client <name>', 'name of the client acting for the user')
  .option('--ttl <duration>', 'lifetime: 30s, 15m, up to 24h', '15m')
  .option('--organization <slug|id>', 'with organizations, the one the token works in (default: where a new session starts)')
  .option('--verified-only', 'require a verified email address')
