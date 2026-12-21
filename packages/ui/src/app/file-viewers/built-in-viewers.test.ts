import { describe, expect, it } from 'vitest'
import { builtInViewers, fileViewerFor } from './built-in-viewers'

describe("Protobase's own file viewers", () => {
  it('open HTML, Markdown, PDF and raster images in the app', () => {
    for (const type of ['text/html', 'text/markdown', 'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']) expect(fileViewerFor(type), type).toBeDefined()
  })

  it('open no SVG, whose script a viewer would run on the app, nor any other type, which downloads', () => {
    expect(fileViewerFor('image/svg+xml')).toBeUndefined()
    expect(fileViewerFor('application/zip')).toBeUndefined()
    expect(Object.keys(builtInViewers)).not.toContain('image/svg+xml')
  })
})
