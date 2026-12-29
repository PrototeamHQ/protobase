import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { origin } from './mcp-app'

// Recorded from each client_id on 2026-12-29.
export const documents = [
  {
    client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
    client_name: 'Claude',
    client_uri: 'https://claude.ai',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
    grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  },
  {
    client_id: 'https://chatgpt.com/oauth/client.json',
    client_uri: 'https://chatgpt.com/',
    client_ip_ranges_uri: 'https://openai.com/chatgpt-connectors-oauth.json',
    redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
    client_name: 'ChatGPT',
    logo_uri: 'https://persistent.oaistatic.com/sonic/misc/openai-logo.png',
    token_endpoint_auth_method: 'private_key_jwt',
    token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
    grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
    response_types: ['code'],
    token_endpoint_auth_signing_alg: 'RS256',
    jwks_uri: 'https://chatgpt.com/oauth/jwks.json',
  },
] as const

// Serve the published metadata unchanged, with a fresh test signing key at its advertised URL.
export const documentClient = async (document: typeof documents[number]) => {
  const { client_id, token_endpoint_auth_method } = document
  const keys = token_endpoint_auth_method === 'private_key_jwt' ? await generateKeyPair(document.token_endpoint_auth_signing_alg) : undefined
  const fetchClientMetadata = async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url === client_id) return Response.json(document)
    if (keys && 'jwks_uri' in document && url === document.jwks_uri) return Response.json({ keys: [await exportJWK(keys.publicKey)] })
    throw new Error(`Unexpected metadata URL ${url}`)
  }
  const authenticate = async (): Promise<Record<string, string>> => {
    if (!keys) return {}
    const assertion = await new SignJWT({}).setProtectedHeader({ alg: 'RS256' }).setIssuer(client_id).setSubject(client_id)
      .setAudience(`${origin}/api/auth/oauth2/token`).setIssuedAt().setExpirationTime('60s').setJti(crypto.randomUUID()).sign(keys.privateKey)
    return { client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: assertion }
  }
  return { fetchClientMetadata, authenticate }
}
