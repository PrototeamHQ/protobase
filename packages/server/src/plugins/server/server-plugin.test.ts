import { describe, expect, it } from 'vitest'
import { defineServerPlugin, isServerPlugin } from './server-plugin'

describe('defineServerPlugin', () => {
  it('declares a plugin a package default-exports, by a name in lowercase words', () => {
    const plugin = defineServerPlugin({ name: 'review-tools', contribute: () => ({}) })
    expect(isServerPlugin(plugin)).toBe(true)
    expect(isServerPlugin({ name: 'review-tools', contribute: () => ({}) })).toBe(false)
    expect(() => defineServerPlugin({ name: 'Review Tools', contribute: () => ({}) })).toThrow('Server plugin "Review Tools" needs a name in lowercase words joined by -, such as members-badges')
  })
})
