import { readFileSync } from 'node:fs'
import path from 'node:path'
import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'
import { configSchemaText, runtimeSchemaFile, runtimeSchemaText, schemaFile } from './config-schema'

const root = path.join(import.meta.dirname, '..', '..')
const published = readFileSync(schemaFile, 'utf8')
const validate = new Ajv({ allErrors: true, strict: false }).compile(JSON.parse(published))

describe('the JSON Schema of protobase.config.json', () => {
  it('is the one ProtobaseConfig makes now: bun run config:schema writes it again', () => {
    expect(published).toBe(configSchemaText())
  }, 60_000)

  it('keeps the runtime schema in sync with all settings and code values in ProtobaseConfig', () => {
    expect(readFileSync(runtimeSchemaFile, 'utf8')).toBe(runtimeSchemaText())
  }, 60_000)

  it("takes the ERP's config as JSON, with its $env values", () => {
    const erp = JSON.parse(readFileSync(path.join(root, 'packages/cli/tests/fixtures/erp-json/protobase.config.json'), 'utf8'))
    expect(validate({ $schema: './node_modules/@protobase/config/schema.json', ...erp })).toBe(true)
  })

  it('refuses a key no config has, a value of the wrong type and an argument type that does not exist', () => {
    expect(validate({ timezon: 'UTC' })).toBe(false)
    expect(validate({ auth: { roles: 3 } })).toBe(false)
    expect(validate({ jobs: { 'send-invoice': { arguments: { invoiceId: 'integr' } } } })).toBe(false)
    expect(validate({ files: { providers: { archive: { kind: 'ftp' } } } })).toBe(false)
  })

  it('takes $env for settings that read text or lists', () => {
    expect(validate({ secret: { $env: 'PROTOBASE_SECRET' }, jobs: { nightly: { schedule: { $env: 'NIGHTLY', default: '0 2 * * *' } } } })).toBe(true)
    expect(validate({ previousSecrets: { $env: 'OLD_SECRETS', split: ',' } })).toBe(true)
    expect(validate({ secret: { $env: 'PROTOBASE_SECRET', fallback: 'x' } })).toBe(false)
  })

  it('takes numbers within the setting’s limits or environment references', () => {
    expect(validate({ jobs: { nightly: { maxAttempts: 5 } } })).toBe(true)
    expect(validate({ jobs: { nightly: { maxAttempts: { $env: 'ATTEMPTS' } } } })).toBe(true)
    expect(validate({ jobs: { nightly: { maxAttempts: 2.5 } } })).toBe(false)
    expect(validate({ jobs: { nightly: { maxAttempts: 0 } } })).toBe(false)
    const layer = { id: 'base', label: 'Base', tiles: 'https://example.com/{z}/{x}/{y}', attribution: '' }
    expect(validate({ maps: { layers: [{ ...layer, maxzoom: 24 }] } })).toBe(true)
    expect(validate({ maps: { layers: [{ ...layer, maxzoom: 25 }] } })).toBe(false)
  })

  it('takes a boolean key only as true or false, not as an $env value that reads as text', () => {
    expect(validate({ unsubscribe: true, userTables: false })).toBe(true)
    expect(validate({ unsubscribe: { $env: 'UNSUBSCRIBE' } })).toBe(false)
    expect(validate({ userTables: { $env: 'USER_TABLES', default: true } })).toBe(false)
  })

  it('takes an object key only as an object, with $env values inside it, not as an $env value that reads as text', () => {
    expect(validate({ auth: { tables: { prefix: { $env: 'AUTH_PREFIX' }, user: { name: { $env: 'USER_TABLE' } } } } })).toBe(true)
    expect(validate({ auth: { tables: { $env: 'AUTH_TABLES' } } })).toBe(false)
    expect(validate({ auth: { tables: { user: { $env: 'USER_TABLE' } } } })).toBe(false)
    expect(validate({ auth: { $env: 'AUTH' } })).toBe(false)
  })
})
