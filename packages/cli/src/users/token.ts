import { withLogsOnStderr } from './command-output'
import { issueToken, TokenRoleRequired } from '@protobase/server'
import { askTokenRole } from './ask'
import { withUserCommandAuth, type LoadUserCommandConfig } from './command-auth'
import type { TokenOptions } from './token-options'
import { parseTtl } from './ttl'

/** Print just the token so callers can capture it for an Authorization header. */
export const tokenCommand = async (loadConfig: LoadUserCommandConfig, email: string, options: TokenOptions, out: (text: string) => void) => {
  const ttlSeconds = parseTtl(options.ttl)
  const token = await withLogsOnStderr(async () => {
    const issued = await withUserCommandAuth(loadConfig, async (auth) => {
      const request = { email, ttlSeconds, organization: options.organization, verifiedOnly: options.verifiedOnly, role: options.role, client: options.client }
      try {
        return await issueToken(auth, request)
      } catch (error) {
        if (!(error instanceof TokenRoleRequired)) throw error
        return issueToken(auth, { ...request, role: await askTokenRole(error.roles) })
      }
    })
    return issued.token
  })
  out(`${token}\n`)
}
