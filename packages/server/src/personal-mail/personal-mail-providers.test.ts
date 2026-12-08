import { describe, expect, it } from 'vitest'
import { gmailSendScope, gmailSettingsScope } from './gmail'
import { resolvePersonalMail } from './personal-mail-providers'

describe('resolvePersonalMail', () => {
  it('links Gmail through Google sign-in, asking for offline access and the send scope alone', () => {
    const { linkable: [gmail], unconfigured } = resolvePersonalMail(['gmail'], ['github', 'google'], true)
    expect(unconfigured).toEqual([])
    expect(gmail).toMatchObject({ id: 'gmail', name: 'Gmail', signInProvider: 'google', scopes: [gmailSendScope], linkParams: { access_type: 'offline', prompt: 'consent' } })
  })

  it('stops at startup on a provider it does not know', () => {
    expect(() => resolvePersonalMail(['outlook'], ['google'], true)).toThrow('auth.personalMail: "outlook" is not a mail provider; use one of gmail')
  })

  it('keeps a provider whose sign-in provider is missing apart, as unconfigured, instead of stopping startup', () => {
    const { linkable, unconfigured } = resolvePersonalMail(['gmail'], ['github'], true)
    expect(linkable).toEqual([])
    expect(unconfigured).toMatchObject([{ id: 'gmail', signInProvider: 'google' }])
  })

  it('still stops at startup on what is wrong with an unconfigured provider', () => {
    expect(() => resolvePersonalMail(['gmail'], [], false)).toThrow('turn on auth.encryptOAuthTokens')
    expect(() => resolvePersonalMail([{ provider: 'gmail', scopes: ['https://mail.google.com/'] }], [], true)).toThrow('does not take the scope')
  })

  it('stops at startup when the linked accounts\' tokens would be stored in plain text, naming the setting', () => {
    expect(() => resolvePersonalMail(['gmail'], ['google'], false)).toThrow("auth.personalMail: the linked mailboxes' tokens would be stored in plain text; turn on auth.encryptOAuthTokens")
    expect(resolvePersonalMail([], ['google'], false)).toEqual({ linkable: [], unconfigured: [] })
  })
})

describe('resolvePersonalMail with added scopes', () => {
  it('adds an optional scope the provider offers and keeps its listing ability', () => {
    const [gmail] = resolvePersonalMail([{ provider: 'gmail', scopes: [gmailSettingsScope] }], ['google'], true).linkable
    expect(gmail).toMatchObject({ scopes: [gmailSendScope], addedScopes: [gmailSettingsScope] })
    expect(gmail!.list_sender_addresses).toBeTypeOf('function')
  })

  it('adds none without them', () => {
    expect(resolvePersonalMail(['gmail'], ['google'], true).linkable[0]!.addedScopes).toEqual([])
  })

  it('stops at startup on a scope the provider does not offer, naming it', () => {
    expect(() => resolvePersonalMail([{ provider: 'gmail', scopes: ['https://mail.google.com/'] }], ['google'], true)).toThrow('auth.personalMail: Gmail does not take the scope "https://mail.google.com/"; use one of https://www.googleapis.com/auth/gmail.settings.basic')
  })
})
