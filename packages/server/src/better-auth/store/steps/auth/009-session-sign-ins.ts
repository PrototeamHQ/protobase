import { ddl } from '../../ddl'
import type { Step } from '../step'

/**
 * What a session's token sign-in names: the provider, its own session id (`sid`) and the device's name, all null for a
 * session that began otherwise or with a token without them; and the index that finds the sessions of one session at the
 * provider, which its back-channel logout ends.
 */
export const sessionSignIns: Step = {
  step: 9,
  version: 22,
  name: 'session_sign_ins',
  title: 'The provider, provider session and device of a session that began with a token sign-in',
  tables: [],
  statements: ({ table }) => {
    const session = table('session')
    const s = session.columns
    return [
      ddl`alter table ${session} add column ${s.sign_in_provider} text`,
      ddl`alter table ${session} add column ${s.sign_in_sid} text`,
      ddl`alter table ${session} add column ${s.device_name} text`,
      ddl`create index ${session.index('session_sign_in_sid_idx')} on ${session} (${s.sign_in_provider}, ${s.sign_in_sid}) where ${s.sign_in_sid} is not null`,
    ]
  },
}
