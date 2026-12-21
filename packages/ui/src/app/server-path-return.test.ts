import { describe, expect, it } from 'vitest'
import { leavesForServerPath } from './server-path-return'

describe('leaving for a path the server serves', () => {
  const here = '/oidc/staff?request=7'

  it('happens for the path signing in came back to when no route of the app holds it', () => {
    expect(leavesForServerPath({ held: false, returned: here, here })).toBe(true)
  })

  it('does not for a route of the app, nor a path opened another way', () => {
    expect(leavesForServerPath({ held: true, returned: here, here })).toBe(false)
    expect(leavesForServerPath({ held: false, returned: undefined, here })).toBe(false)
    expect(leavesForServerPath({ held: false, returned: '/oidc/staff?request=8', here })).toBe(false)
  })

  it('happens for that path whatever form its query was written in, as the router rewrites it', () => {
    const authorize = '/oauth2/authorize?client_id=app&scope=openid%20profile&prompt'
    expect(leavesForServerPath({ held: false, returned: authorize, here: '/oauth2/authorize?client_id=app&scope=openid+profile&prompt=' })).toBe(true)
  })
})
