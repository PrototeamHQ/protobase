import { beforeAll, describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

describe.skipIf(!(await postgresTemplateReady('empty')))('staff on Postgres', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Awaited<ReturnType<typeof app.as>>
  beforeAll(async () => {
    app = await serve('staff()', { ...rolesWithoutCompanies, customer: [{ 'employees.read': { filter: 'user_id = @user.id' } }] })
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  const hire = async (values: object) => {
    const made = await books('employees', values)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return made.body
  }

  it('keeps an employee with a job, a manager and a status', async () => {
    const lead = await hire({ name: 'Noor Bakker', job_title: 'Head of installation', hired_at: '2024-03-01' })
    expect(lead).toMatchObject({ organization_id: 'main', status: 'active', hired_at: '2024-03-01', manager_id: null, department: null, user_id: null })
    const fitter = await hire({ name: 'Sem Visser', department: 'Installation', manager_id: lead.id })
    expect((await books(`employees?filter=manager_id=${lead.id}`)).body.items).toMatchObject([{ id: fitter.id }])
    expect((await books(`employees/${fitter.id}`, { status: 'left' }, 'PATCH')).body).toMatchObject({ status: 'left' })
    expect((await books('employees?filter=status="active"')).body.items).toMatchObject([{ id: lead.id }])
  })

  it('refuses an employee who is their own manager, and a second employee for an account', async () => {
    const { id } = await hire({ name: 'Ann', user_id: 'ann' })
    expect((await books(`employees/${id}`, { manager_id: id }, 'PATCH')).status).toBe(400)
    expect((await books('employees', { name: 'Ann again', user_id: 'ann' })).status).toBe(409)
  })

  it('does not exist for a role that is not granted it', async () => {
    expect((await (await app.as('kim'))('employees')).status).toBe(404)
  })

  it('lets a role read only the record of the person signed in', async () => {
    await hire({ name: 'Bob', user_id: 'bob' })
    expect((await (await app.as('bob'))('employees')).body.items).toMatchObject([{ name: 'Bob' }])
  })
})
