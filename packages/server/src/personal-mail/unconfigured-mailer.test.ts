import { describe, expect, it } from 'vitest'
import { gmail } from './gmail'
import { PersonalMailError } from './personal-mail-error'
import { unconfiguredMailer } from './unconfigured-mailer'

describe('unconfiguredMailer', () => {
  const mailer = unconfiguredMailer([{ ...gmail(), addedScopes: [] }])

  it('refuses to send or choose a sender, naming the provider that is not set up', async () => {
    const refused = new PersonalMailError('not_configured', 'gmail')
    await expect(mailer.send({ to: 'bo@example.com', subject: 'Hi', text: 'Hi' })).rejects.toEqual(refused)
    await expect(mailer.sender('ana@example.com')).rejects.toEqual(refused)
    await expect(mailer.senders()).rejects.toEqual(refused)
  })

  it('lists nothing on a refresh, as no mailbox can be connected', async () => {
    expect(await mailer.refresh()).toEqual([])
  })

  it('answers as a 409 problem with its code', () => {
    expect(new PersonalMailError('not_configured', 'gmail')).toMatchObject({ status: 409, slug: 'personal-mail-not-configured', extras: { code: 'not_configured', provider: 'gmail' } })
  })
})
