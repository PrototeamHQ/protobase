import { describe, expect, it } from 'vitest'
import type { FieldModel, ResourceModel } from '@protobase/schema'
import { connectUrl, draftValues, isConnectMessage } from './connect-window'

const field = (name: string, extra: Partial<FieldModel> = {}) => ({ name, column: name, type: 'text', nullable: true, readOnly: false, filterable: false, sortable: false, aliases: [], ...extra }) as FieldModel
const sites = { name: 'sites', primaryKey: ['id'], fields: { name: field('name'), public: field('public', { type: 'boolean' }), token: field('token', { sensitive: true }), logo: field('logo', { type: 'file' }) } } as unknown as ResourceModel

describe('draftValues', () => {
  it('keeps the fields as text, but empty ones, objects and sensitive ones', () => {
    expect(draftValues(sites, { name: 'Shop', public: false, token: 'secret', logo: { name: 'a.png' }, other: 'x', empty: '' })).toEqual({ name: 'Shop', public: 'false' })
  })
})

describe('connectUrl', () => {
  it("takes an https address, or the app's own, and nothing else", () => {
    expect(connectUrl({ url: 'https://code.example/install?state=1' }, 'http://localhost:3000')).toBe('https://code.example/install?state=1')
    expect(connectUrl({ url: '/back' }, 'http://localhost:3000')).toBe('http://localhost:3000/back')
    expect(connectUrl({ url: 'http://evil.example' }, 'http://localhost:3000')).toBeUndefined()
    expect(connectUrl({ url: 'javascript:alert(1)' }, 'http://localhost:3000')).toBeUndefined()
    expect(connectUrl({ link: 'https://x' }, 'http://localhost:3000')).toBeUndefined()
    expect(connectUrl('https://x', 'http://localhost:3000')).toBeUndefined()
  })
})

describe('isConnectMessage', () => {
  it("takes only a connection's message of that name with text values", () => {
    expect(isConnectMessage({ protobase: 'connect', name: 'code', values: { installation_id: '7' } }, 'code')).toBe(true)
    expect(isConnectMessage({ protobase: 'connect', name: 'other', values: {} }, 'code')).toBe(false)
    expect(isConnectMessage({ protobase: 'connect', name: 'code', values: { id: 7 } }, 'code')).toBe(false)
    expect(isConnectMessage('connect', 'code')).toBe(false)
  })
})
