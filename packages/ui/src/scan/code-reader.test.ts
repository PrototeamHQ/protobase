import { expect, it, vi } from 'vitest'
import { loadCodeReader } from './code-reader'

const brought = vi.hoisted(() => vi.fn())
vi.mock('./brought-reader', () => ({ brought }))

const found = (rawValue: string) => ({ detect: async () => [{ rawValue, format: 'qr_code', boundingBox: { x: 0, y: 0, width: 1, height: 1 } }] })
const browserWith = (formats: string[]) =>
  class {
    static getSupportedFormats = async () => formats
    detect = found('own').detect
  }
const all = ['aztec', 'ean_13', 'ean_8', 'upc_a', 'code_39', 'code_128', 'data_matrix', 'qr_code']
const video = { videoWidth: 10, videoHeight: 10 } as HTMLVideoElement

it("takes the browser's own reader where it knows every code", async () => {
  expect(await (await loadCodeReader(browserWith(all)))(video)).toEqual(['own'])
  expect(brought).not.toHaveBeenCalled()
})

it('brings its own where the browser has none, or one that knows fewer codes', async () => {
  brought.mockReturnValue(found('brought'))
  expect(await (await loadCodeReader(undefined))(video)).toEqual(['brought'])
  expect(await (await loadCodeReader(browserWith(['qr_code'])))(video)).toEqual(['brought'])
})
