import { fromBase64Url } from '@protobase/schema/internal'

/** The claims of a JWT, read from its payload, or undefined for text that is none; its signature is the server's business. */
export const jwtPayload = (token: string): Record<string, unknown> | undefined => {
  const payload = token.split('.')[1]
  if (!payload) return
  try {
    const claims: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)))
    return typeof claims === 'object' && claims !== null ? (claims as Record<string, unknown>) : undefined
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof DOMException && error.name === 'InvalidCharacterError')) return
    throw error
  }
}
