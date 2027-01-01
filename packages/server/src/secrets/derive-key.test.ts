import { hkdfSync } from 'node:crypto'
import { expect, it } from 'vitest'
import { deriveKey } from './derive-key'

it('derives the key any HKDF does, another for each purpose', async () => {
  expect(await deriveKey('secret', 'protobase live token')).toEqual(new Uint8Array(hkdfSync('sha256', 'secret', new Uint8Array(0), 'protobase live token', 32)))
  expect(await deriveKey('secret', 'one')).not.toEqual(await deriveKey('secret', 'other'))
})
