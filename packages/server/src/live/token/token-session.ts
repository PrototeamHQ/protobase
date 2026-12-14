/** What the session id of a personal access token's relay tickets and live tokens starts with, unlike a sign-in session's. */
export const accessTokenSessionPrefix = 'personal-access-token:'

/** The session id a personal access token's relay tickets and live tokens are bound to, which its revocation ends. */
export const accessTokenSession = (id: string) => `${accessTokenSessionPrefix}${id}`
