import { describe, expect, it } from 'vitest'
import { migrationSummary, signInGuide } from './summary'

const none = { snapshot: undefined, file: undefined }

describe('migrationSummary', () => {
  it('names the snapshot and the file written, relative to the current directory', () => {
    expect(migrationSummary({ snapshot: '/app/protobase.snapshot.json', file: '/app/db/migrations/004_owned_definitions.sql' }, '/app', { hasAuth: true, compared: true })).toBe(
      "wrote protobase.snapshot.json: `protobase migrate` applies the framework's own steps it records\nwrote db/migrations/004_owned_definitions.sql: `protobase migrate` applies it with the project's migrations\n",
    )
  })

  it('says nothing was written when nothing differs', () => {
    expect(migrationSummary(none, '/app', { hasAuth: true, compared: true })).toBe('protobase.snapshot.json and the migrations make what the config needs; nothing to write\n')
  })

  it('says the features besides the auth store and the schema modules were not compared without a database', () => {
    expect(migrationSummary(none, '/app', { hasAuth: true, compared: false })).toContain('DATABASE_URL is not set, so only the auth store and the schema modules were compared, with the snapshot')
  })

  it('says sign-in is off rather than leave it to "nothing to write"', () => {
    expect(migrationSummary(none, '/app', { hasAuth: false, compared: true })).toBe(`protobase.snapshot.json and the migrations make what the config needs; nothing to write\nsign-in is off, so nothing was written for it: see ${signInGuide}\n`)
  })
})
