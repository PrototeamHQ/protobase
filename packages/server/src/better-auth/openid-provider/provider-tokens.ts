import { signJWT, type JwtOptions } from 'better-auth/plugins'
import type { AuthContext } from '../organizations/store'

/** Sign outside a request, using the provider's own keys and an explicit token type. */
export const signProviderToken = (context: AuthContext, payload: Record<string, unknown>, typ: string) => {
  const { options } = context.getPlugin('jwt') as unknown as { options: JwtOptions }
  return signJWT({ context } as never, { options, payload, header: { typ } })
}
