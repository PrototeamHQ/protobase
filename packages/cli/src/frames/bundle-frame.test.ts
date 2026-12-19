import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundleFrame } from './bundle-frame'

// A frame drawn with the app's Button, Dialog, Spinner and Field, from @protobase/ui/frame and its stylesheet
const bundle = path.join(import.meta.dirname, '../../tests/fixtures/ui-frame/main.tsx')

describe('bundleFrame', () => {
  it("compiles Tailwind for the app's components and the frame's own classes, with the app's tokens", async () => {
    const { script, styles } = await bundleFrame({ bundle })
    expect(styles).not.toMatch(/@import\s*["']tailwindcss|@source|@theme|@apply/)
    // A component's utility, which reads the app's token, and one of the frame's own files
    expect(styles).toContain('.bg-primary{background-color:var(--primary)}')
    expect(styles).toContain('.gap-3{')
    // The tokens' defaults, light and dark, under the values the app sends
    expect(styles).toMatch(/\[data-theme=["']?dark["']?\]\{[^}]*--background:#0f0f11/)
    expect(script).toContain('Rename the machine')
    // Only the parts' texts, not the app's catalogue
    expect(script).toContain('Keep mine')
    expect(script).not.toContain('No rows.')
  }, 60_000)
})
