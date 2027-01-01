import { expect, it } from 'vitest'
import { createSigner } from './signer'

const parts = ['private:1/a.pdf', 1_800_000_000]

it('makes the signatures it always made, so a file URL signed before an upgrade still opens', async () => {
  const signer = createSigner('signer-test-secret')
  // Made by the Web Crypto signer this one replaced.
  const before = 'Y8ZqGA9B_KNHfh_IDvvdSiHFmod5VU9bPx9hBSXxO78'
  expect(await signer.sign('download', parts)).toBe(before)
  expect(await signer.verify('download', parts, before)).toBe(true)
})

it('refuses a signature of another purpose, value or secret, or text that is none', async () => {
  const signer = createSigner('signer-test-secret')
  const signature = await signer.sign('download', parts)
  expect(await signer.verify('upload', parts, signature)).toBe(false)
  expect(await signer.verify('download', ['private:1/b.pdf', parts[1]], signature)).toBe(false)
  expect(await createSigner('another secret').verify('download', parts, signature)).toBe(false)
  for (const text of ['', signature.slice(1), `${signature}=`]) expect(await signer.verify('download', parts, text)).toBe(false)
})
