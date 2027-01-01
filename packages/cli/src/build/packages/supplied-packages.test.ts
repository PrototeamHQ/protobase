import { describe, expect, it } from 'vitest'
import { suppliedPackages } from './supplied-packages'

describe('suppliedPackages', () => {
  it('holds the packages a bundle gets where it is served, not the others the CLI runs on', () => {
    for (const name of ['@protobase/layout', '@protobase/server', '@react-email/render', 'kysely', 'react', 'react-email', 'sharp']) expect(suppliedPackages.has(name)).toBe(true)
    for (const name of ['@protobase/cli', 'semver', 'react/jsx-runtime']) expect(suppliedPackages.has(name)).toBe(false)
  })
})
