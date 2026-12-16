import { describe, expect, it, vi } from 'vitest'
import { checkRelease } from './release-check'

const bridgeAnswering = (answer: () => Promise<unknown>) => ({ nativePromise: vi.fn(answer) })

describe('checkRelease', () => {
  it("asks the native updater for the server's release, which reads release.json without the page's CORS", async () => {
    const bridge = bridgeAnswering(async () => ({ bundleId: '0123456789abcdef' }))
    expect(await checkRelease(bridge)).toBe('0123456789abcdef')
    expect(bridge.nativePromise).toHaveBeenCalledWith('LiveUpdate', 'fetchRelease', {})
  })

  it('is none when the updater read no release, or names something that is no release id', async () => {
    for (const answer of [{}, undefined, { bundleId: 7 }, { bundleId: '../x' }, { bundleId: '0123456789ABCDEF' }]) {
      expect(await checkRelease(bridgeAnswering(async () => answer))).toBeUndefined()
    }
  })

  it('is none when the binary cannot tell, as one whose updater has no fetchRelease', async () => {
    expect(await checkRelease(bridgeAnswering(async () => Promise.reject(new Error('not implemented'))))).toBeUndefined()
  })
})
