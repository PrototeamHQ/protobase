import { messages } from '../locale/messages'

const text = messages('connect')

/** The visitor signs in first. Only the server can resume the signed request and grant access. */
export const connectPromptFor = (query?: string) => {
  const request = new URLSearchParams(query)
  const scopes = request.get('scope')?.split(' ') ?? []
  if (scopes.includes('mcp') || scopes.includes('api')) {
    return { title: text('connectTitle'), description: text(scopes.includes('mcp') ? 'connectMcp' : 'connectApi') }
  }
  const description = [
    text('signInAccess'),
    scopes.includes('email') && text('shareEmail'),
    scopes.includes('profile') && text('shareProfile'),
  ].filter(Boolean).join(' ')
  return { title: text('signInTitle'), description }
}
