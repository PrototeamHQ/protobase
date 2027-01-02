import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAdmin } from '@protobase/server'
import { defineRoles } from '@protobase/schema'
import { contact, contactRequests, contactRequestsView } from './contact'
import { meterReading, meterReadings } from './meter-reading'
import { newContactRequests } from './notify'
import project from './protobase.config'
import { repair } from './repair'
import { roles } from './roles'
import '../../test-support/load-server'

// The documentation shows these files; this keeps what it says about them true.

const db = new Kysely<any>({
  dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (kysely) => new PostgresIntrospector(kysely), createQueryCompiler: () => new PostgresQueryCompiler() },
})

const start = () => createAdmin({ resources: [contactRequests], views: [contactRequestsView], formTemplates: [contact, repair], subscriptions: [newContactRequests], db, authenticate: () => ({ user: { id: 1, roles: ['admin'] } }), options: { roles } })

describe('the meter reading on a picture', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is a form the server takes, for anyone', async () => {
    vi.stubEnv('PROTOBASE_FORMS_SECRET', 'a long random secret')
    const visitors = defineRoles({ anonymous: [{ 'meter_readings.create': ['reading', 'serial_number', 'notes'] }] })
    await expect(createAdmin({ resources: [meterReadings], formTemplates: [meterReading], db, authenticate: () => ({ user: { id: 1, roles: ['anonymous'] } }), options: { roles: visitors } })).resolves.toBeDefined()
  })
})

describe('the contact form', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('asks for the request fields the anonymous role creates, five times a minute per client', async () => {
    expect(contact.model).toMatchObject({ name: 'contact', target: { fields: ['name', 'email', 'topic', 'message'] }, perMinute: 5 })
    expect(roles.limits).toEqual([{ role: 'anonymous', capability: 'contact_requests.create', fields: ['name', 'email', 'topic', 'message'] }])
    expect(project.jobs).toHaveProperty('email-contact-request')
  })

  it('starts with a secret to sign its bot checks, and not without one', async () => {
    vi.stubEnv('PROTOBASE_SECRET', undefined)
    vi.stubEnv('PROTOBASE_FORMS_SECRET', undefined)
    await expect(start()).rejects.toThrow('Public forms need a secret')
    vi.stubEnv('PROTOBASE_FORMS_SECRET', 'a long random secret')
    expect((await start()).jobs.map((job) => job.name)).toContain('changes.dispatch')
  })
})
