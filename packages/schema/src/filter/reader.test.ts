import { describe, expect, it } from 'vitest'
import { checkFilter } from './check'
import { invoiceModel } from './fixtures'
import { parseFilter } from './parse'
import { printFilter } from './print'
import { fillReader, readerName, type ReaderValues } from './reader'

const parsed = (source: string) => {
  const result = parseFilter(source)
  if (!result.ok || !result.ast) throw new Error(`parse failed: ${source}: ${result.errors.map((error) => error.message).join('; ')}`)
  return result.ast
}

const parseErrors = (source: string) => {
  const result = parseFilter(source)
  if (result.ok) throw new Error(`expected errors: ${source}`)
  return result.errors
}

const someone: ReaderValues = { id: 'u-1', roles: ['staff', 'admin'], organization_id: 7 }
const visitor: ReaderValues = { roles: ['anonymous'] }

describe('@user in a filter', () => {
  it('reads a comparison with @user.<name> as the field compared with the session', () => {
    expect(parsed('ownerId = @user.id')).toMatchObject({ kind: 'reader', op: '=', field: { path: ['ownerId'] }, name: 'id' })
    expect(parsed('customerId != @user.organization_id')).toMatchObject({ kind: 'reader', op: '!=', name: 'organization_id' })
    expect(parsed('in(title, @user.roles)')).toMatchObject({ kind: 'reader', op: 'in', field: { path: ['title'] }, name: 'roles' })
  })

  it('prints it back as written', () => {
    expect(printFilter(parsed('ownerId = @user.id AND in(title, @user.roles)'))).toBe('ownerId = @user.id AND in(title, @user.roles)')
  })

  it('refuses @user anywhere a value of the session cannot stand', () => {
    expect(parseErrors('title = @user.roles')[0]).toMatchObject({ code: 'unsupported', message: '@user.roles is a list of roles' })
    expect(parseErrors('ownerId = @user.email')[0]).toMatchObject({ code: 'unsupported', message: '@user.email is nothing the session says' })
    expect(parseErrors('in(ownerId, @user.id)')[0]).toMatchObject({ code: 'unsupported', hint: 'Write field = @user.id' })
    expect(parseErrors('in(title, "x", @user.roles)')[0]).toMatchObject({ code: 'unsupported', hint: 'Write in(field, @user.roles)' })
    expect(parseErrors('meta:@user.id')[0]).toMatchObject({ code: 'unsupported' })
  })

  it('names only what the session says', () => {
    expect(readerName(['@user', 'id'])).toBe('id')
    expect(readerName(['@user', 'email'])).toBeUndefined()
    expect(readerName(['@user', 'id', 'x'])).toBeUndefined()
    expect(readerName(['user', 'id'])).toBeUndefined()
  })
})

describe('fillReader', () => {
  it('writes the session values in, so the filter compares the field with them', () => {
    const filled = fillReader(parsed('ownerId = @user.id AND customerId = @user.organization_id AND in(title, @user.roles)'), someone)
    expect(printFilter(filled)).toBe('ownerId = "u-1" AND customerId = 7 AND in(title, "staff", "admin")')
  })

  it('fills the subfilter of a related() term too', () => {
    const filled = fillReader(parsed('related(customerId, customers.id, (owner_id = @user.id))'), someone)
    expect(filled).toMatchObject({ kind: 'related', filter: { kind: 'compare', value: { kind: 'string', value: 'u-1' } } })
  })

  it('holds for no record where the session has no value, whatever the comparison', () => {
    expect(fillReader(parsed('ownerId != @user.id'), visitor)).toMatchObject({ kind: 'or', args: [] })
    expect(fillReader(parsed('customerId = @user.organization_id'), visitor)).toMatchObject({ kind: 'or', args: [] })
    expect(fillReader(parsed('in(title, @user.roles)'), { roles: [] })).toMatchObject({ kind: 'or', args: [] })
  })
})

describe('checkFilter with @user', () => {
  it('checks the filled filter, with the session values as written values', () => {
    const result = checkFilter(invoiceModel, parsed('title = @user.id'), { reader: someone })
    expect(result).toMatchObject({ ok: true, filter: { kind: 'compare', field: { name: 'title' }, value: { value: 'u-1' } } })
  })

  it('refuses an unfilled one, which only the API fills', () => {
    const result = checkFilter(invoiceModel, parsed('title = @user.id'))
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'unsupported', message: '@user.id is filled in from the session' }] })
  })

  it('checks a config filter as its field compared with some value, needing the field filterable and the operator allowed', () => {
    expect(checkFilter(invoiceModel, parsed('ownerId = @user.id'), { reader: 'sample' })).toMatchObject({ ok: true, filter: { kind: 'present', field: { name: 'ownerId' } } })
    expect(checkFilter(invoiceModel, parsed('notes = @user.id'), { reader: 'sample' })).toMatchObject({ ok: false, errors: [{ code: 'not-filterable' }] })
    expect(checkFilter(invoiceModel, parsed('active > @user.id'), { reader: 'sample' })).toMatchObject({ ok: false, errors: [{ code: 'operator-not-allowed' }] })
    expect(checkFilter(invoiceModel, parsed('in(meta, @user.roles)'), { reader: 'sample' })).toMatchObject({ ok: false, errors: [{ code: 'operator-not-allowed' }] })
  })
})
