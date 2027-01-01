import { describe, expect, it } from 'vitest'
import { fromBase64Url, toBase64Url } from './base64url'

describe('toBase64Url and fromBase64Url', () => {
  it('write bytes as Node does, without padding, and read them back', () => {
    for (const bytes of [[], [251], [251, 255], [251, 255, 190, 0]].map((list) => new Uint8Array(list))) {
      expect(toBase64Url(bytes)).toBe(Buffer.from(bytes).toString('base64url'))
      expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes)
    }
  })

  it('take more bytes than a call takes arguments', () => {
    const bytes = new Uint8Array(2_000_000).fill(7)
    expect(fromBase64Url(toBase64Url(bytes)).length).toBe(bytes.length)
  })

  it('read padded text, and throw on text that is none', () => {
    expect(fromBase64Url('-_8=')).toEqual(new Uint8Array([251, 255]))
    expect(() => fromBase64Url('no base64!')).toThrow(DOMException)
  })
})
