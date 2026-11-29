import { describe, expect, it } from 'vitest'
import { maxIdentifierBytes } from '../../../names/identifier-length'
import { resolveNames } from '../../../names/resolve-names'
import { revocationRoutine, revocationTriggers } from '../../../revocations/revocation-names'
import { userTable } from '../../../user-table'
import { ddlText } from '../../ddl'
import { migrationNames, type StepInput } from '../step'
import { tokenRevocations } from './007-token-revocations'

const input: StepInput = { organizations: undefined, firstOn: true, usersThere: false }

// The statements of the step and of what it adds to the member table, with the revocation table named `name`.
const statements = (name: string) => {
  const names = migrationNames({ schema: undefined, names: resolveNames({ schema: undefined, modules: ['auth', 'organizations'], tables: { token_revocation: { name } } }), users: userTable(), uuidIds: false })
  return [...tokenRevocations.statements(names, input), ...tokenRevocations.adds!.organizations!(names, input)].map(ddlText).join('\n')
}

describe('the token revocations step', () => {
  it('gives each function and trigger a name of its own that Postgres keeps whole, however long the table name', () => {
    const name = 'r'.repeat(maxIdentifierBytes)
    const text = statements(name)
    const created = [...text.matchAll(/create (?:or replace )?(function|trigger) (?:"public"\.)?"([^"]+)"/g)].map((match) => ({ kind: match[1]!, name: match[2]! }))
    const named = (kind: string) => created.filter((one) => one.kind === kind).map((one) => one.name)
    expect(new Set(named('function')).size).toBe(4)
    expect(new Set(named('trigger')).size).toBe(6)
    for (const { name } of created) expect(Buffer.byteLength(name)).toBeLessThanOrEqual(maxIdentifierBytes)
    // The reads look for the user table's trigger by the name it was made with.
    expect(named('trigger')).toContain(revocationRoutine(name, revocationTriggers.user))
  })

  it('writes every entry under the lock that keeps ids in commit order, taken only for a batch with entries', () => {
    const text = statements('token_revocation')
    const inserts = [...text.matchAll(/insert into "token_revocation"/g)]
    const locked = [...text.matchAll(/if exists \(select [^;]*\) then\n {4}perform pg_catalog\.pg_advisory_xact_lock\('"token_revocation"'::regclass::oid::bigint\);\n {4}insert into "token_revocation" [^;]*;\n {2}end if;/g)]
    expect(inserts).toHaveLength(6)
    expect(locked).toHaveLength(inserts.length)
  })
})
