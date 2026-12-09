import { describe, expect, it } from 'vitest'
import { nextMigrationName } from './migration-file'

describe('nextMigrationName', () => {
  it('numbers one past the highest migration, as wide as the others', () => {
    expect(nextMigrationName(['001_core.sql', '008_calculated_totals.sql', '002_crm.sql'], 'auth')).toBe('009_auth.sql')
    expect(nextMigrationName(['0099_big.sql'], 'auth')).toBe('0100_auth.sql')
    expect(nextMigrationName(['.gitkeep', 'README.md', 'notes_1.sql'], 'auth')).toBe('001_auth.sql')
    expect(nextMigrationName([], 'auth_passkeys')).toBe('001_auth_passkeys.sql')
  })

  it('refuses a name that is not a plain file name', () => {
    expect(() => nextMigrationName([], '../auth')).toThrow(/Invalid migration name/)
    expect(() => nextMigrationName([], 'Auth Changes')).toThrow(/Invalid migration name/)
  })
})
