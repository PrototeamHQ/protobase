import type { Session } from '../types'

/** What the session id of a personal access token's relay tickets and live tokens starts with, unlike a sign-in session's. */
export const accessTokenSessionPrefix = 'personal-access-token:'

/** A personal access token's client id, also the session id its relay tickets and live tokens are bound to. */
export const accessTokenSession = (id: string) => `${accessTokenSessionPrefix}${id}`

/** Personal access tokens retain direct API access. MCP calls and delegated clients act only as clients. */
export const outsideClient = ({ client, accessToken }: Session) =>
  Boolean(client && !(accessToken && client.id === accessTokenSession(accessToken.id) && client.scopes.includes('api')))
