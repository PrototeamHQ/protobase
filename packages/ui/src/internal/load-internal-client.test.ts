// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { internalShellKey, loadInternalClient } from './load-internal-client'

const pageNaming = (content?: string) => {
  const page = document.implementation.createHTMLDocument('app')
  if (content !== undefined) page.head.insertAdjacentHTML('beforeend', `<meta name="protobase-internal-client" content="${content}">`)
  return page
}

describe("loading the hosting platform's client code", () => {
  it('imports the module the page names, once the shell has handed out what it draws with', async () => {
    const client = { shellActions: () => null }
    const importModule = vi.fn(async (url: string) => {
      const shell = (globalThis as Record<symbol, { ui: { defineInternalClient: unknown }; react: { useState: unknown } }>)[internalShellKey]!
      expect(typeof shell.ui.defineInternalClient).toBe('function')
      expect(typeof shell.react.useState).toBe('function')
      return { default: url === 'https://app.example/-/internal-client.0123456789ab.js' ? client : undefined }
    })
    expect(await loadInternalClient(pageNaming('/-/internal-client.0123456789ab.js'), 'https://app.example', importModule)).toBe(client)
  })

  it('loads nothing for a page that names none', async () => {
    const importModule = vi.fn()
    expect(await loadInternalClient(pageNaming(), 'https://app.example', importModule)).toEqual({})
    expect(importModule).not.toHaveBeenCalled()
  })

  it("refuses a name that is not the server's path, and a module with no client as its default export", async () => {
    const importModule = vi.fn(async () => ({ default: 'nothing' }))
    for (const named of ['https://elsewhere.example/x.js', '/assets/own.js', '/-/internal-client.0123456789ab.js?x']) await expect(loadInternalClient(pageNaming(named), 'https://app.example', importModule)).rejects.toThrow('which is not the path the server serves it at')
    expect(importModule).not.toHaveBeenCalled()
    await expect(loadInternalClient(pageNaming('/-/internal-client.0123456789ab.js'), 'https://app.example', importModule)).rejects.toThrow('has no defineInternalClient(...) as its default export')
  })
})
