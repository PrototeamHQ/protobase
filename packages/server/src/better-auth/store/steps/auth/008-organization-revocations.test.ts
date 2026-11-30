import { describe, expect, it } from 'vitest'
import { maxIdentifierBytes } from '../../../names/identifier-length'
import { resolveNames } from '../../../names/resolve-names'
import { revocationRoutine, revocationTriggers } from '../../../revocations/revocation-names'
import { userTable } from '../../../user-table'
import { ddlText } from '../../ddl'
import { migrationNames, type StepInput } from '../step'
import { organizationRevocations } from './008-organization-revocations'

const input: StepInput = { organizations: undefined, firstOn: true, usersThere: false }

describe('the organization revocations step', () => {
  it('names its function and trigger after the revocation table, kept whole by Postgres however long its name', () => {
    const name = 'r'.repeat(maxIdentifierBytes)
    const names = migrationNames({ schema: undefined, names: resolveNames({ schema: undefined, modules: ['auth', 'organizations'], tables: { token_revocation: { name } } }), users: userTable(), uuidIds: false })
    const text = organizationRevocations.adds!.organizations!(names, input).map(ddlText).join('\n')
    const routine = revocationRoutine(name, revocationTriggers.organization)
    expect(Buffer.byteLength(routine)).toBeLessThanOrEqual(maxIdentifierBytes)
    expect(text).toContain(`create or replace function "${routine}"()`)
    expect(text).toContain(`create trigger "${routine}" after delete on "organization"`)
  })
})
