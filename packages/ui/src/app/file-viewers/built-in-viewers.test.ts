import { describe, expect, it } from 'vitest'
import { builtInViewers, fileViewerFor } from './built-in-viewers'

describe("Protobase's own file viewers", () => {
  it('open exactly HTML, Markdown, PDF and the raster images browsers draw, each in its own viewer', () => {
    expect(Object.keys(builtInViewers).sort()).toEqual(['application/pdf', 'image/avif', 'image/bmp', 'image/gif', 'image/jpeg', 'image/png', 'image/webp', 'text/html', 'text/markdown'])
    const image = builtInViewers['image/png']
    for (const type of ['image/avif', 'image/bmp', 'image/gif', 'image/jpeg', 'image/webp']) expect(builtInViewers[type], type).toBe(image)
    const own = new Set([builtInViewers['text/html'], builtInViewers['text/markdown'], builtInViewers['application/pdf'], image])
    expect(own.size).toBe(4)
  })

  it('open no SVG, whose script a viewer would run on the app, nor any other type, which downloads', () => {
    expect(fileViewerFor('image/svg+xml')).toBeUndefined()
    expect(fileViewerFor('application/zip')).toBeUndefined()
  })
})
