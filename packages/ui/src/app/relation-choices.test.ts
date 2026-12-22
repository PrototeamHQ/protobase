import { describe, expect, it } from 'vitest'
import { bothFilters, choicesFilter } from './relation-choices'

const choices = { filter: 'host_id = {{@form.host_id}} AND for_vms = true' }

describe('choicesFilter', () => {
  it("fills the filter's form slots, a picked relation by its key", () => {
    expect(choicesFilter(choices, () => 7)).toEqual({ filter: 'host_id = 7 AND for_vms = true', waiting: false })
    expect(choicesFilter(choices, () => ({ key: '7', label: 'Rack 7' }))).toEqual({ filter: 'host_id = 7 AND for_vms = true', waiting: false })
  })

  it('quotes a text value, so it stays one value', () => {
    expect(choicesFilter({ filter: 'zone = "{{@form.zone}}"' }, () => 'eu "west"').filter).toBe('zone = "eu \\"west\\""')
  })

  it('waits while a value it reads is empty', () => {
    expect(choicesFilter(choices, () => '')).toEqual({ filter: undefined, waiting: true })
    expect(choicesFilter(choices, () => null)).toEqual({ filter: undefined, waiting: true })
  })

  it('narrows nothing without a filter', () => {
    expect(choicesFilter(undefined, () => 1)).toEqual({ filter: undefined, waiting: false })
    expect(choicesFilter({ orderBy: 'name' }, () => 1)).toEqual({ filter: undefined, waiting: false })
  })
})

describe('bothFilters', () => {
  it('joins two filters, or keeps the one there is', () => {
    expect(bothFilters('a = 1', 'b = 2')).toBe('(a = 1) AND (b = 2)')
    expect(bothFilters('a = 1', undefined)).toBe('a = 1')
    expect(bothFilters(undefined, undefined)).toBeUndefined()
  })
})

describe('choices the caller may not have', () => {
  it('offer none', () => {
    expect(choicesFilter({ unavailable: true }, () => undefined)).toEqual({ filter: undefined, waiting: true })
  })
})
