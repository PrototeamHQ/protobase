import { describe, expect, it } from 'vitest'
import { declaredFrames } from './frame-declarations'

describe('declaredFrames', () => {
  it('reads the frames a module declares, their bundles resolved from its folder', () => {
    const code = `import { frame, Image } from '@protobase/layout'
import * as layout from '@protobase/layout'
export const SystemMap = frame('SystemMap', { bundle: './system-map/main.tsx', fallback: [] })
export const Console = layout.frame<{ vm: string }>("Console", { needs: 'record', bundle: '../frames/console.ts' })
`
    expect(declaredFrames(code, '/app/config/today/page.tsx')).toEqual([
      { name: 'SystemMap', bundle: '/app/config/today/system-map/main.tsx', file: '/app/config/today/page.tsx' },
      { name: 'Console', bundle: '/app/config/frames/console.ts', file: '/app/config/today/page.tsx' },
    ])
  })

  it('reads nothing of a module that does not import frame from @protobase/layout', () => {
    expect(declaredFrames(`const frame = (a, b) => b\nexport const x = frame('X', { bundle: './x.ts' })`, '/app/x.ts')).toEqual([])
  })

  it('refuses a frame whose name or bundle it cannot read', () => {
    const code = `import { frame } from '@protobase/layout'
const entry = './main.tsx'
export const Map = frame('Map', { bundle: entry })
`
    expect(() => declaredFrames(code, '/app/map.ts')).toThrow("/app/map.ts:3: frame() takes its name and its bundle as strings")
  })
})
