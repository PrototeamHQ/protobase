import type { FrameTheme } from './protocol'

/**
 * Puts the app's theme on the frame's page: its CSS custom properties on the root element, and its mode as the
 * root's `color-scheme` and `data-theme`, so the page's styles draw with the app's colours.
 */
export const applyTheme = (theme: FrameTheme, root: HTMLElement = document.documentElement) => {
  for (const [name, value] of Object.entries(theme.tokens)) if (name.startsWith('--')) root.style.setProperty(name, value)
  root.style.colorScheme = theme.mode
  root.dataset.theme = theme.mode
}
