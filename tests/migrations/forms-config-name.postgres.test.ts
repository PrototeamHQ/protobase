import { beforeAll, describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { rolesWithoutCompanies, serve, setupTimeoutMs } from './business-modules-support'

// A form of the app's own config, beside those the business makes
const config = `
  import { formTemplate } from '@protobase/schema'
  export const contact = formTemplate('contact', { target: { resource: 'currencies', fields: ['code', 'name', 'symbol'] }, access: 'public', title: 'Contact us', thanks: 'Thanks' })
`

describe.skipIf(!(await postgresTemplateReady('empty')))('a form made in an app that has one of its own', () => {
  let app: Awaited<ReturnType<typeof serve>>
  let books: Awaited<ReturnType<typeof app.as>>
  beforeAll(async () => {
    app = await serve('currencies(), forms()', { ...rolesWithoutCompanies, anonymous: [{ 'currencies.create': ['code', 'name', 'symbol'] }] }, config)
    books = await app.as('books')
    return () => app.stop()
  }, setupTimeoutMs)

  it('takes no address of the config, whose form would open in its place', async () => {
    expect((await (await app.request('/api/forms/contact')).json()).title).toBe('Contact us')
    const refused = { status: 422, body: { errors: [{ field: 'slug', message: 'The app has a form of its own at the address "contact"' }] } }
    for (const form of [{ name: 'Contact' }, { name: 'Ask us', slug: 'contact' }]) expect(await books('form_templates', form)).toMatchObject(refused)
    const { body: template } = await books('form_templates', { name: 'Ask us' })
    expect(await books(`form_templates/${template.id}`, { slug: 'contact' }, 'PATCH')).toMatchObject(refused)
  })

  it('is not published at an address the config took since', async () => {
    const { body: template } = await books('form_templates', { name: 'Get in touch' })
    await books('form_questions', { template_id: template.id, position: 1, label: 'Message', type: 'text' })
    await app.database.exec(`update forms.templates set slug = 'contact' where id = ${template.id}`)
    const publish = () => books(`form_templates/${template.id}:create`, { action: 'publish' })
    expect(await publish()).toMatchObject({ status: 422, body: { detail: expect.stringContaining('The app has a form of its own at the address "contact", so give this one another') } })
    expect((await books(`form_templates/${template.id}`, { slug: 'get-in-touch' }, 'PATCH')).status).toBe(200)
    expect((await publish()).status).toBe(201)
  })
})
