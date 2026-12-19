import { describe, expect, it } from 'vitest'
import { callMemberName } from './call'

const names = { names: { caller: 'Caller' }, others: 'Staff member' }
const ann = { id: 'u-ann', name: 'Ann Lee' }

describe("a Call block's member names", () => {
  it('names a member by `names` first, then the signed-in person by their own name, then `others`', () => {
    expect(callMemberName('caller', names, ann)).toBe('Caller')
    expect(callMemberName('u-ann', names, ann)).toBe('Ann Lee')
    expect(callMemberName('u-bob', names, ann)).toBe('Staff member')
  })

  it('names the signed-in person You without a name, and any other member by itself without `others`', () => {
    expect(callMemberName('u-ann', {}, { id: 'u-ann', name: '' })).toBe('You')
    expect(callMemberName('u-bob', {}, ann)).toBe('u-bob')
    expect(callMemberName('u-bob', {}, undefined)).toBe('u-bob')
  })
})
