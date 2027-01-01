import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('the values of an outside system', () => {
  const { open } = withApp()
  const code = '0b5a4f0e-6f2a-4a3c-9d4e-1f2a3b4c5d6e'

  it('finds a related record by a uuid however it is written, and sets only the row aside whose value is none', async () => {
    const app = await open({}, { map: { score: 'score', company_id: { from: 'company.id', matchBy: 'code' } } })
    const [company] = await app.all(sqlOf(`insert into companies (name, code) values ('Ours', '${code}') returning id`))
    const written = [code, code.toUpperCase(), `{${code}}`, code.replaceAll('-', '')]
    const good = written.map((id) => app.crm.create('contacts', { company: { id, name: '' } }))
    const bad = app.crm.create('contacts', { company: { id: 'nonsense', name: '' } })
    await app.poll()
    for (const { id } of good) expect(await app.contact(id)).toMatchObject({ company_id: company.id })
    expect(await app.contact(bad.id)).toBeUndefined()
    expect(await app.problems()).toMatchObject([{ remote_key: bad.id, problem: expect.stringContaining('invalid input syntax for type uuid') }])
  })

  it('fills a relation with the key the source gives, and sets a row aside whose value is no key', async () => {
    const app = await open({}, { map: { company_id: 'company.id' } })
    const [company] = await app.all(sqlOf(`insert into companies (name) values ('Ours') returning id`))
    const [good, bad] = [String(company.id), 'nonsense'].map((id) => app.crm.create('contacts', { company: { id, name: '' } }))
    await app.poll()
    expect(await app.contact(good!.id)).toMatchObject({ company_id: company.id })
    expect(await app.problems()).toMatchObject([{ remote_key: bad!.id, problem: 'company_id “nonsense” is not a number' }])
  })

  it('only keeps which records there are when the map fills nothing', async () => {
    const app = await open({}, { map: {} })
    for (let n = 0; n < 3; n++) app.crm.create('contacts', { first: '', last: '' })
    await app.poll()
    await app.poll()
    expect((await app.differences()).count).toBe(3)
  })
})
