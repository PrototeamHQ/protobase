import { ddl } from '../../ddl'
import type { Step } from '../step'

/**
 * The origins the OpenID provider's token exchange issued ID tokens for in each of its sessions, once per session and
 * origin, with the subject the tokens named: what the session's back-channel logout reaches when it ends. They go with
 * the session.
 */
export const sessionAudiences: Step = {
  step: 2,
  version: 23,
  name: 'session_audiences',
  title: 'The origins each session of the OpenID provider got ID tokens for',
  tables: ['session_audience'],
  statements: ({ table, idRef }) => {
    const audience = table('session_audience')
    const a = audience.columns
    return [
      ddl`create table ${audience} (
  id bigint generated always as identity primary key,
  ${a.session_id} ${idRef} not null references ${table('session')} (id) on delete cascade,
  ${a.audience} text not null,
  ${a.subject} text not null,
  ${a.created_at} timestamptz not null
)`,
      ddl`create unique index ${audience.index('session_audience_session_id_audience_uidx')} on ${audience} (${a.session_id}, ${a.audience})`,
    ]
  },
}
