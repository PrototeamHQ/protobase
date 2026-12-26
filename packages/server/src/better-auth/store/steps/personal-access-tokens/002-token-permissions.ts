import { ddl } from '../../ddl'
import type { Step } from '../step'

/** Existing personal tokens already work at both endpoints. New issuers must write the permissions explicitly. */
export const tokenPermissions: Step = {
  step: 2,
  version: 25,
  name: 'token_permissions',
  title: 'The permissions of each personal access token',
  tables: [],
  statements: ({ table }) => {
    const token = table('personal_access_token')
    return [
      ddl`alter table ${token} add column ${token.columns.permissions} jsonb default '["api","mcp"]'::jsonb`,
      ddl`alter table ${token} alter column ${token.columns.permissions} drop default`,
    ]
  },
}
