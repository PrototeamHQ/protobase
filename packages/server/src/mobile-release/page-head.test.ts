import { describe, expect, it } from 'vitest'
import { checkPageHead } from './page-head'

describe('checkPageHead', () => {
  it('passes a page with a </head> and fails one without', () => {
    expect(() => checkPageHead('<html><head><title>x</title></head></html>')).not.toThrow()
    expect(() => checkPageHead('<HEAD></HEAD>')).toThrow('has no </head>')
    expect(() => checkPageHead('<body></body>')).toThrow('has no </head>')
  })
})
