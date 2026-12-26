import { Console } from 'node:console'
import { issueToken } from '@protobase/server'
import { withUserCommandAuth, type LoadUserCommandConfig } from './command-auth'
import type { TokenOptions } from './token-options'
import { parseTtl } from './ttl'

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
    const issued = await withUserCommandAuth(loadConfig, (auth) => issueToken(auth, { email, ttlSeconds, organization: options.organization, verifiedOnly: options.verifiedOnly }))
    token = issued.token
  } finally {
    process.stdout.write = write
    globalThis.console = console
  }
  out(`${token}\n`)
}
