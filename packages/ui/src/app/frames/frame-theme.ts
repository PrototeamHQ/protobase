import type { FrameTheme } from '@protobase/frame/protocol'

/**
 * The app's theme tokens a frame draws with, as the app's theme and the project's set them: the token contract of
 * tokens.css, which the app's components read and so `@protobase/ui/frame` reads in a frame, and Tailwind's names for
 * its colours, fonts and radii, which a frame's own canvas or styles may read.
 */
export const frameThemeTokens = [
  '--background', '--surface', '--muted', '--border', '--border-strong', '--foreground', '--muted-foreground', '--faint-foreground',
  '--primary', '--primary-hover', '--primary-foreground', '--primary-soft', '--primary-border', '--primary-text',
  '--success', '--success-soft', '--success-text', '--warning', '--warning-soft', '--warning-text',
  '--danger', '--danger-soft', '--danger-text', '--violet', '--violet-soft', '--violet-text',
  '--sidebar', '--shadow-pop', '--radius', '--font', '--font-code', '--backdrop',
  '--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6', '--chart-7', '--chart-8',
  '--color-background', '--color-surface', '--color-foreground', '--color-muted', '--color-muted-foreground', '--color-faint-foreground', '--color-border', '--color-border-strong',
  '--color-primary', '--color-primary-foreground', '--color-primary-hover', '--color-primary-soft', '--color-primary-text', '--color-primary-border',
  '--color-success', '--color-success-soft', '--color-success-text', '--color-warning', '--color-warning-soft', '--color-warning-text',
  '--color-danger', '--color-danger-soft', '--color-danger-text', '--color-violet', '--color-violet-soft', '--color-violet-text',
  '--font-sans', '--font-mono', '--radius-sm', '--radius-md', '--radius-lg', '--radius-xl',
] as const

/** The theme the app draws in now, `mode` and the values of its tokens on `root`, for a frame to draw in too. */
export const currentFrameTheme = (mode: FrameTheme['mode'], root: Element = document.documentElement): FrameTheme => {
  const style = getComputedStyle(root)
  const tokens = Object.fromEntries(frameThemeTokens.flatMap((name) => {
    const value = style.getPropertyValue(name).trim()
    return value === '' ? [] : [[name, value]]
  }))
  return { mode, tokens }
}
