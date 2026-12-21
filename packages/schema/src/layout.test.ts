import { describe, expect, it } from 'vitest'
import { layout as l } from './layout'
describe('a tab that says a value is gone', () => {
  it('goes with a parameter, and says something', () => {
    expect(l.tab('Development', [], { param: 'branch', value: 'development', gone: '{{value}} is gone.' })).toMatchObject({ gone: '{{value}} is gone.' })
    expect(() => l.tab('Development', [], { gone: '{{value}} is gone.' })).toThrow('"gone" goes with "param"')
    expect(() => l.tab('Development', [], { param: 'branch', gone: ' ' })).toThrow('"gone" is empty')
  })
})
