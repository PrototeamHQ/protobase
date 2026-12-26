import type { ConfigCommand } from '@protobase/config'
import type { MergedConfig } from './merge-config'
import { currentOrganizations } from './organizations-shape'

const listOf = (text: string | undefined) => text?.split(',').map((part) => part.trim()).filter(Boolean)

// The config's `auth`, with `organizations` in the current shape (`currentOrganizations`).
const authOf = (auth: MergedConfig['auth'], command: ConfigCommand) => {
  if (!auth) return {}
  if (command === 'dev' && auth.mcp && auth.mcp !== true) {
    const { additionalUrls: _, ...mcp } = auth.mcp
    auth = { ...auth, mcp }
  }
  if (auth.organizations === undefined) return auth
  return { ...auth, organizations: currentOrganizations(auth.organizations) }
}

/**
 * The merged config with Protobase's defaults filled in where it leaves a key out:
 *
 * - `url`: `PROTOBASE_URL`, or in `protobase dev` the dev server's own address;
 * - `secret`: `PROTOBASE_SECRET`;
 * - `previousSecrets`: `PROTOBASE_PREVIOUS_SECRETS`, comma separated;
 * - `auth`: on, with its own defaults, unless it is `false` or `authenticate.jwksUrl` trusts an auth server elsewhere;
 * - `auth.trustedOrigins`: `PROTOBASE_TRUSTED_ORIGINS`, comma separated;
 * - `auth.organizations`: `true`, or options without `enabled`, as a Protobase before 0.130 took them, turn them on.
 *
 * The other keys' defaults are the API's own, applied where they are used (`apiPath` `/api/v1`, `timezone` UTC, ...).
 */
export const withDefaults = (config: MergedConfig, command: ConfigCommand, env: Record<string, string | undefined>): MergedConfig => {
  const url = config.url ?? (env.PROTOBASE_URL?.trim() || undefined) ?? (command === 'dev' ? env.PROTOBASE_DEV_URL : undefined)
  const secret = config.secret ?? (env.PROTOBASE_SECRET?.trim() || undefined)
  const previousSecrets = config.previousSecrets ?? listOf(env.PROTOBASE_PREVIOUS_SECRETS)
  const authOn = config.auth !== false && (config.auth !== undefined || !config.authenticate?.jwksUrl)
  const trustedOrigins = listOf(env.PROTOBASE_TRUSTED_ORIGINS)
  const { auth: _, ...rest } = config
  return {
    ...rest,
    ...(url && { url }),
    ...(secret && { secret }),
    ...(previousSecrets?.length && { previousSecrets }),
    ...(authOn && { auth: { ...(trustedOrigins && { trustedOrigins }), ...authOf(config.auth, command) } }),
  }
}
