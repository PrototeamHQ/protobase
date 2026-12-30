import type { Authenticator } from '../types'
import { checkedUrl } from '../checked-url'
import type { TrustedApp } from './app-tokens'

export type { TrustedApp } from './app-tokens'

/**
 * Admits the users of the `apps` this API trusts beside its own: a token whose issuer is one of theirs is verified
 * against that app's keys, its roles given theirs here and its user id made `<sub>@<that app's host>`, unique beside this
 * app's own users; every other token goes to `own`. A trusted app cannot have `ownIssuer`.
 */
export const withTrustedApps = (own: Authenticator, ownIssuer: string, apps: readonly TrustedApp[]): Authenticator => {
  if (apps.length === 0) return own
  const byIssuer = new Map(apps.map((app) => {
    const issuer = checkedUrl(app.issuer.trim(), `The trusted app's issuer "${app.issuer}"`)
    if (issuer === checkedUrl(ownIssuer, 'issuer')) throw new Error(`The trusted app ${issuer} is this app itself; its own tokens are admitted already`)
    let authenticate: Authenticator | undefined
    const trusted: Authenticator = async (request) => {
      const { trustedAuthenticator } = await import('./app-tokens')
      authenticate ??= trustedAuthenticator(app, issuer)
      return authenticate(request)
    }
    return [issuer, trusted] as const
  }))
  return async (request) => {
    const { claimedIssuer } = await import('./app-tokens')
    const issuer = claimedIssuer(request)
    const trusted = issuer === undefined ? undefined : byIssuer.get(issuer.replace(/\/+$/, ''))
    return trusted ? trusted(request) : own(request)
  }
}
