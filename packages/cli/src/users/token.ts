import { Console } from 'node:console'
import type { Command } from 'commander'
import type { LoadUserCommandConfig } from './command-auth'
import { parseTtl } from './ttl'

export type TokenOptions = { ttl: string; organization?: string; verifiedOnly?: boolean }

/** The arguments shared by the source CLI and the bundle runtime. */
export const tokenOptions = (command: Command) => command
  .description('Print a bearer token (JWT) for an existing user')
  .argument('<email>')
  .option('--ttl <duration>', 'lifetime: 30s, 15m, up to 24h', '15m')
  .option('--organization <slug|id>', 'with organizations, the one the token works in (default: where a new session starts)')
  .option('--verified-only', 'require a verified email address')

/** Print just the token so callers can capture it for an Authorization header. */
export const tokenCommand = async (loadConfig: LoadUserCommandConfig, email: string, options: TokenOptions, out: (text: string) => void) => {
  const ttlSeconds = parseTtl(options.ttl)
  // App config and auth dependencies may log during loading, so send their output to stderr.
  const { write } = process.stdout
  const console = globalThis.console
  let token: string
  globalThis.console = new Console({ stdout: process.stderr, stderr: process.stderr })
  process.stdout.write = process.stderr.write.bind(process.stderr)
  try {
    const [{ issueToken }, { withUserCommandAuth }] = await Promise.all([import('@protobase/server'), import('./command-auth')])
    const issued = await withUserCommandAuth(loadConfig, (auth) => issueToken(auth, { email, ttlSeconds, organization: options.organization, verifiedOnly: options.verifiedOnly }))
    token = issued.token
  } finally {
    process.stdout.write = write
    globalThis.console = console
  }
  out(`${token}\n`)
}
