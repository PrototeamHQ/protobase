import { describe, expect, it } from 'vitest'
import { appPath, readAppPath } from './app-address'
import { fillAddress } from './address-template'
import { formPath, formRoute, readFormAddress } from './form-address'

describe('form addresses', () => {
  it('puts a form under the app pages, where no resource or page can take its place', () => {
    expect(formPath({ name: 'contact' })).toBe('/-/forms/contact')
    expect(readFormAddress(formPath({ name: 'call-back' }))).toEqual({ name: 'call-back' })
    expect(readAppPath(formPath({ name: 'contact' }), new Set(['forms']))).toBeUndefined()
  })

  it('keeps the step of a form in steps', () => {
    const address = { name: 'contact', step: 'your details' }
    expect(readFormAddress(formPath(address))).toEqual(address)
    expect(readFormAddress('/-/forms/contact?step=')).toEqual({ name: 'contact' })
  })

  it('keeps the record a form is about, and a step behind a second question mark', () => {
    expect(readFormAddress(formPath({ about: { resource: 'jobs', key: '7' } }))).toEqual({ about: { resource: 'jobs', key: '7' } })
    const address = { name: 'co-reading', step: 'photos', about: { resource: 'jobs', key: 'a,b/c' } }
    expect(readFormAddress(formPath(address))).toEqual(address)
    // A broken link says so, rather than opening a form about nothing
    for (const about of ['jobs', 'jobs/', '/7', '']) expect(readFormAddress(`/-/forms/contact?about=${about}`), about).toEqual({ name: 'contact', brokenAbout: true })
    expect(readFormAddress('/-/forms/contact?ref=https://x.test?a=1&step=request')).toEqual({ name: 'contact', step: 'request' })
  })

  it('keeps the filled-in form it opens again', () => {
    const address = { name: 'co-reading', step: 'photos', submission: '12' }
    expect(readFormAddress(formPath(address))).toEqual(address)
    expect(appPath(fillAddress({ kind: 'form', form: '{{form}}', submission: '{{id}}' }, { form: 'co-reading', id: 12 }))).toBe('/-/forms/co-reading?submission=12')
  })

  it('reads nothing else as a form', () => {
    for (const path of [`${formRoute}/`, '/forms/contact', `${formRoute}/contact/extra`, `${formRoute}/Contact`, `${formRoute}/a%20b`, '/-/sign-in']) {
      expect(readFormAddress(path), path).toBeUndefined()
    }
  })
})
