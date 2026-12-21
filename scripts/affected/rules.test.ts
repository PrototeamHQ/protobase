import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { matches, resolveEdges } from './changes.mjs'
import { site } from './rules.mjs'

describe('the affected rules', () => {
  it('name only files the repository tracks, so the selection of a pull request can be made at all', () => {
    expect(() => resolveEdges()).not.toThrow()
  })

  it("take every story Storybook plays into the site's sources, the ones the published site leaves out among them", () => {
    const stories = execFileSync('git', ['ls-files', '*.stories.tsx'], { encoding: 'utf8' }).split('\n').filter((file) => file !== '' && !file.startsWith('docs/'))
    expect(stories.filter((file) => !matches(file, site.loads))).toEqual([])
  })
})

