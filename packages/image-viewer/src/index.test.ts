import { describe, expect, it } from 'vitest'
import imageViewer from './index'

describe('the image viewer plugin', () => {
  it('still attaches, and registers no viewer, as the admin app opens images itself', () => {
    expect(imageViewer.name).toBe('image-viewer')
    expect(imageViewer.fileViewers).toBeUndefined()
  })
})
