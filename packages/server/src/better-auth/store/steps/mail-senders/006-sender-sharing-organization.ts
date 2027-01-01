import { ddl } from '../../ddl'
import type { Step } from '../step'

/**
 * The organization each shared From address was shared in, NULL while it is unshared or while organizations are off.
 * A shared address is only ever in reach of members of that organization, never another organization its owner also
 * belongs to.
 */
export const senderSharingOrganization: Step = {
  step: 6,
  version: 25,
  name: 'sender_sharing_organization',
  title: 'The organization each shared From address is shared in',
  tables: [],
  statements: ({ table }) => {
    const sender = table('mail_sender')
    const s = sender.columns
    return [
      ddl`alter table ${sender} add column ${s.shared_organization_id} text`,
      ddl`create index ${sender.index('mail_sender_shared_organization_idx')} on ${sender} (${s.shared_organization_id}) where ${s.shared_at} is not null and ${s.shared_organization_id} is not null`,
    ]
  },
}
