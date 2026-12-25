import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import { applyTheme } from './apply-theme'

export default { title: 'Frame/Theme' } satisfies Meta

const page = `<!doctype html>
<style>
  @layer base { :root { --background: white; } }
  :root { --muted: #345678; --accent: #456789; --border: #56789a; }
  body { background: var(--background); color: var(--muted); }
</style>
<p>Frame content</p>`

export const PageColors: StoryObj = {
  tags: ['play', '!dev'],
  render: () => <iframe title="Themed page" srcDoc={page} />,
  play: async ({ canvasElement }) => {
    const root = await waitFor(() => {
      const doc = canvasElement.querySelector('iframe')?.contentDocument
      if (!doc?.querySelector('p')) throw new Error('The frame has not loaded')
      return doc.documentElement
    })
    const tokens = { '--muted': '#aaa', '--accent': '#bbb', '--border': '#ccc', '--background': '#eee' }
    const colors = () => {
      const style = getComputedStyle(root)
      return Object.fromEntries(Object.keys(tokens).map((token) => [token, style.getPropertyValue(token).trim()]))
    }
    const pageColors = { '--muted': '#345678', '--accent': '#456789', '--border': '#56789a' }

    applyTheme({ mode: 'light', tokens }, root)
    await expect(colors()).toEqual({ ...pageColors, '--background': '#eee' })

    applyTheme({ mode: 'dark', tokens: { ...tokens, '--background': '#111', '--muted': '#222' } }, root)
    await expect(colors()).toEqual({ ...pageColors, '--background': '#111' })
    await expect(root).toHaveAttribute('data-theme', 'dark')
    await expect(getComputedStyle(root).colorScheme).toBe('dark')
  },
}
