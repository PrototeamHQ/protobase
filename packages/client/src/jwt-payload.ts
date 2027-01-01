import { fromBase64Url } from '@protobase/schema/internal'

/** The claims of a JWT, read from its payload, or undefined for text without one; its signature is the server's business. */
export const jwtPayload = (token: string): Record<string, unknown> | undefined => {
  const payload = token.split('.')[1]
  if (!payload) return
  return JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as Record<string, unknown>
}
