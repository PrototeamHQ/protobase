import { describe, expect, it, vi } from 'vitest'
import { PersonalMailError } from '../../personal-mail/personal-mail-error'
import { enablerMailbox } from './enabler-mailbox'

const message = { to: 'client@example.com', subject: 'Invoice 7', text: 'Attached.' }

describe('enablerMailbox', () => {
  it("sends from the mailbox of whoever turned the run's version on, read at each send, in the workflow's organization", async () => {
    const sent: Array<{ userId: string; organizationId?: string | null }> = []
    let enabler: { userId: string; organizationId?: string | null } | null = { userId: 'ada', organizationId: 'org-a' }
    const mailbox = enablerMailbox(async () => enabler, (userId, organizationId) => ({ send: async () => { sent.push({ userId, organizationId }); return {} } }))
    await mailbox.send(message)
    enabler = { userId: 'grace', organizationId: 'org-b' }
    await mailbox.send(message)
    expect(sent).toEqual([{ userId: 'ada', organizationId: 'org-a' }, { userId: 'grace', organizationId: 'org-b' }])
  })

  it('sends nothing and fails not_linked when nobody turned it on as themselves, or they may no longer', async () => {
    const send = vi.fn(async () => ({}))
    await expect(enablerMailbox(async () => null, () => ({ send })).send(message)).rejects.toEqual(new PersonalMailError('not_linked'))
    expect(send).not.toHaveBeenCalled()
  })
})
