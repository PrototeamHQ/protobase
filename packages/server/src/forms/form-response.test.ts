import { describe, expect, it } from 'vitest'
import { FieldInput, formPage, Trans, translations } from '@protobase/layout'
import { f, formTemplate, resource, view } from '@protobase/schema'
import type { Deps } from '../deps'
import type { FormsRuntime } from './runtime'
import { formRoutes } from './routes'

const requests = resource('requests').table('requests').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id)
const { model } = formTemplate<typeof requests>('contact', { target: { resource: 'requests' }, access: 'public', thanks: 'Thanks!' })
const form = {
  template: model,
  fields: ['name'],
  model: requests.toModel(),
  view: view<typeof requests>('requests').fields((r) => ({ name: r.name.label('Your name') })).toModel(),
  tree: formPage([Trans({ i18nKey: 'hello' }), FieldInput({ source: 'name' })]),
}
const texts = translations({ en: { hello: 'Hello', unused: 'Unused', 'resources.requests.fields.name.label': 'Your name' }, nl: { hello: 'Hallo', unused: 'Ongebruikt', 'resources.requests.fields.name.label': 'Uw naam' } } as never)
const ask = async (language: string, deps: Partial<Deps> = { translations: texts }) => {
  const response = await formRoutes(deps as Deps, { forms: new Map([['contact', form]]) } as unknown as FormsRuntime, () => { throw new Error('A public form asks for no sign-in') }).request('/contact', { headers: { 'accept-language': language } })
  return { vary: response.headers.get('vary'), body: (await response.json()) as { texts?: unknown; view: { fields: Record<string, unknown> } } }
}

describe("a form's page", () => {
  it("carries the texts its tree names and its labels in the visitor's language, which caches keep apart", async () => {
    const dutch = await ask('nl-NL,nl;q=0.9')
    expect(dutch.body.texts).toEqual({ locale: 'nl', messages: { hello: 'Hallo' } })
    expect(dutch.body.view.fields).toEqual({ name: { label: 'Uw naam' } })
    expect(dutch.vary).toBe('Accept-Language')
    expect((await ask('en')).body).toMatchObject({ texts: { locale: 'en', messages: { hello: 'Hello' } }, view: { fields: { name: { label: 'Your name' } } } })
  })

  it('carries no texts for an app without translations', async () => {
    expect((await ask('nl', {})).body).not.toHaveProperty('texts')
  })
})
