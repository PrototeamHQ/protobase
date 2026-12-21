import { describe, expect, it } from 'vitest'
import { resolveEdges } from './changes.mjs'

describe('the affected rules', () => {
  it('name only files the repository tracks, so the selection of a pull request can be made at all', () => {
    expect(() => resolveEdges()).not.toThrow()
  })
})
