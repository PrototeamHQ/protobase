// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { builtInViewers, fileViewerFor } from './built-in-viewers'

vi.mock('./html-viewer', () => ({ HtmlViewer: () => 'html viewer' }))
vi.mock('./markdown/markdown-viewer', () => ({ MarkdownViewer: () => 'markdown viewer' }))
vi.mock('./pdf/pdf-view', () => ({ PdfView: () => 'pdf viewer' }))
vi.mock('./image/image-view', () => ({ ImageView: () => 'image viewer' }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

describe("Protobase's own file viewers", () => {
  it('open exactly HTML, Markdown, PDF and the raster images browsers draw, each in its own viewer', () => {
    expect(Object.keys(builtInViewers).sort()).toEqual(['application/pdf', 'image/avif', 'image/bmp', 'image/gif', 'image/jpeg', 'image/png', 'image/webp', 'text/html', 'text/markdown'])
    const image = builtInViewers['image/png']
    for (const type of ['image/avif', 'image/bmp', 'image/gif', 'image/jpeg', 'image/webp']) expect(builtInViewers[type], type).toBe(image)
    const own = new Set([builtInViewers['text/html'], builtInViewers['text/markdown'], builtInViewers['application/pdf'], image])
    expect(own.size).toBe(4)
  })

  it.each([
    ['text/html', 'html viewer'],
    ['text/markdown', 'markdown viewer'],
    ['application/pdf', 'pdf viewer'],
    ['image/png', 'image viewer'],
  ])('open %s in the %s', async (type, shown) => {
    const { component: Viewer } = fileViewerFor(type)!
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(<Viewer file={{ uri: 'f', name: 'file', type, url: '/f' }} siblings={[]} />))
    await vi.waitFor(() => expect(host.textContent).toBe(shown))
    act(() => root.unmount())
  })

  it('open no SVG, whose script a viewer would run on the app, nor any other type, which downloads', () => {
    expect(fileViewerFor('image/svg+xml')).toBeUndefined()
    expect(fileViewerFor('application/zip')).toBeUndefined()
  })
})
