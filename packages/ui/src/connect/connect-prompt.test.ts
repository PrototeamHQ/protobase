import { expect, it } from 'vitest'
import { connectPromptFor } from './connect-prompt'

it('distinguishes sign-in claims from permission to act', () => {
  expect(connectPromptFor('scope=openid+email+profile').description).toBe('The app wants to confirm who you are. Signing in takes you back to it. It asks for your verified email address. It asks for your name and profile picture.')
  expect(connectPromptFor('scope=openid').description).toBe('The app wants to confirm who you are. Signing in takes you back to it.')
  expect(connectPromptFor('scope=mcp+offline_access').description).toBe('An app wants to use MCP tools on your behalf. Sign in to review its request.')
  expect(connectPromptFor('scope=api').description).toBe('An app wants to use the API on your behalf. Sign in to review its request.')
})
