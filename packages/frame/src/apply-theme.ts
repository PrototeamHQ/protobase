import type { FrameTheme } from './protocol'

const themeRules = new WeakMap<HTMLElement, CSSStyleDeclaration>()
let nextScope = 0

const themeRule = (root: HTMLElement) => {
  const existing = themeRules.get(root)
  if (existing) return existing
  const doc = root.ownerDocument
  const style = doc.createElement('style')
  let selector = ':root'
  if (root !== doc.documentElement) {
    const scope = String(nextScope++)
    root.dataset.pbFrameTheme = scope
    selector = `[data-pb-frame-theme="${scope}"]`
  }
  // The host's theme wins over the base tokens shipped with frame.css. Unlayered page styles can override it.
  style.textContent = `@layer protobase-frame-theme { ${selector} {} }`
  doc.head.append(style)
  const layer = style.sheet?.cssRules[0] as CSSLayerBlockRule | undefined
  const rule = layer?.cssRules[0] as CSSStyleRule | undefined
  if (rule) themeRules.set(root, rule.style)
  return rule?.style
}

/**
 * Gives the frame's page the app's CSS custom properties as defaults its own styles can override, and sets the
 * root's `color-scheme` and `data-theme` to the app's mode.
 */
export const applyTheme = (theme: FrameTheme, root: HTMLElement = document.documentElement) => {
  const style = themeRule(root)
  if (style) {
    style.cssText = ''
    for (const [name, value] of Object.entries(theme.tokens)) if (name.startsWith('--')) style.setProperty(name, value)
  }
  root.style.colorScheme = theme.mode
  root.dataset.theme = theme.mode
}
