import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { sameBytes, sameSecret } from './same-secret'

describe('sameSecret', () => {
  it('takes the secret alone, of any length and text', async () => {
    expect(await sameSecret('sécret', 'sécret')).toBe(true)
    expect(await sameSecret('', '')).toBe(true)
    for (const given of ['', 'sécre', 'sécret ', 'secret', 'secrét', 'sécret\0']) expect(await sameSecret(given, 'sécret')).toBe(false)
  })

  it('takes nothing when either is missing', async () => {
    expect(await sameSecret(undefined, 'secret')).toBe(false)
    expect(await sameSecret('secret', undefined)).toBe(false)
    expect(await sameSecret(undefined, undefined)).toBe(false)
  })
})

describe('sameBytes', () => {
  it('compares bytes, and refuses another length', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    expect(await sameBytes(new Uint8Array([1, 2, 3]), bytes)).toBe(true)
    for (const other of [[1, 2, 4], [1, 2], [1, 2, 3, 0]]) expect(await sameBytes(new Uint8Array(other), bytes)).toBe(false)
  })

  it('compares HMACs of both under one random key, which cannot be read, never the bytes themselves', async () => {
    const sign = vi.spyOn(crypto.subtle, 'sign')
    onTestFinished(() => sign.mockRestore())
    const [given, expected] = [new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4, 5])]
    await sameBytes(given, expected)
    expect(sign.mock.calls.map(([, , bytes]) => bytes)).toEqual([given, expected])
    const [first, second] = sign.mock.calls.map(([, key]) => key)
    expect(first).toBe(second)
    expect(first).toMatchObject({ extractable: false, algorithm: { name: 'HMAC' } })
  })

  it('makes its key again at the next compare when making it failed', async () => {
    vi.resetModules()
    const fresh = await import('./same-secret')
    const generateKey = vi.spyOn(crypto.subtle, 'generateKey').mockRejectedValueOnce(new Error('No key'))
    onTestFinished(() => generateKey.mockRestore())
    const bytes = new Uint8Array([1, 2, 3])
    await expect(fresh.sameBytes(bytes, bytes)).rejects.toThrow('No key')
    expect(await fresh.sameBytes(bytes, bytes)).toBe(true)
  })
})
