import { describe, expect, it, vi } from 'vitest'
import type { AuthContext } from './organizations/store'
import { passkeyCeremony } from './passkey-ceremony'

const ceremony = passkeyCeremony({ domain: 'app.example.com', hosts: ['app.example.com', 'www.example.com'], formerDomain: 'app.example.com', origins: ['https://app.example.com'] })
const createVerificationValue = vi.fn()
const context = { internalAdapter: { createVerificationValue } } as unknown as AuthContext

describe('asking for a passkey', () => {
  it('names no credential to a browser nobody is signed in with', async () => {
    const { options } = await ceremony.ask(context, 'app.example.com', { token: 'link-1' })
    expect(options.allowCredentials).toBeUndefined()
    expect(createVerificationValue).toHaveBeenCalledWith(expect.objectContaining({ identifier: 'link-1', value: expect.stringContaining(options.challenge) }))
  })

  it('asks the authenticator to check who holds the passkey where that is needed', async () => {
    expect((await ceremony.ask(context, 'app.example.com')).options.userVerification).toBe('preferred')
    expect((await ceremony.ask(context, 'app.example.com', { userVerified: true })).options.userVerification).toBe('required')
  })

  it('asks for the passkeys of one of the app\'s own domains only', () => {
    expect(ceremony.domainFor(undefined)).toBe('app.example.com')
    expect(ceremony.domainFor('WWW.example.com')).toBe('www.example.com')
    expect(() => ceremony.domainFor('example.com')).toThrow('no passkeys for that domain')
  })
})
