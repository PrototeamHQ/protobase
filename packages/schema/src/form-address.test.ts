import { describe, expect, it } from 'vitest'
import { readAppPath } from './app-address'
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

  it('reads nothing else as a form', () => {
    for (const path of [formRoute, `${formRoute}/`, '/forms/contact', `${formRoute}/contact/extra`, `${formRoute}/Contact`, `${formRoute}/a%20b`, '/-/sign-in']) {
      expect(readFormAddress(path), path).toBeUndefined()
    }
  })
})
