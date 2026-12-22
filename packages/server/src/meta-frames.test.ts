import { describe, expect, it } from 'vitest'
import { Page, frame } from '@protobase/layout'
import { callerFrames } from './meta-frames'

const SpendMap = frame('SpendMap', { bundle: './map.tsx' })
const Console = frame('Console', { bundle: './console.tsx', needs: 'record' })

describe('callerFrames', () => {
  const pages = [{ name: 'spend', title: 'Spend', tree: Page({ title: 'Spend', children: SpendMap({}) }) }]

  it('names the built page of each frame the caller is shown, and of no other', () => {
    const built = { SpendMap: { src: '/frames/SpendMap.0123456789ab.html', sha256: 'ab'.repeat(32) }, Console: { src: '/frames/Console.ba9876543210.html', sha256: 'cd'.repeat(32) } }
    expect(callerFrames({ pages }, built)).toEqual({ SpendMap: built.SpendMap })
    expect(callerFrames({ pages: [], views: [{ layout: [{ kind: 'blocks', tree: Console({}) }] }] }, built)).toEqual({ Console: built.Console })
  })

  it('names the pages protobase dev serves without built ones', () => {
    expect(callerFrames({ pages }, undefined)).toEqual({ SpendMap: { src: '/frames/SpendMap.html' } })
  })

  it("names a server plugin's own page of its frame, built or in development", () => {
    const plugged = { SpendMap: { src: '/plugins/spend/SpendMap.html', sha256: 'ef'.repeat(32) } }
    expect(callerFrames({ pages }, undefined, plugged)).toEqual(plugged)
    expect(callerFrames({ pages }, { SpendMap: { src: '/frames/SpendMap.0123456789ab.html' } }, plugged)).toEqual(plugged)
  })
})
