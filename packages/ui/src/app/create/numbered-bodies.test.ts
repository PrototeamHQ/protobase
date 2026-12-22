import { describe, expect, it } from 'vitest'
import { numberedBodies } from './use-create-form'

describe('numberedBodies', () => {
  it('is the one body for one record', () => {
    expect(numberedBodies({ name: 'web', vcpus: 2 }, 1, ['name'])).toEqual([{ name: 'web', vcpus: 2 }])
  })

  it('numbers the named text fields of each, and leaves an empty one and the others as they are', () => {
    expect(numberedBodies({ name: 'web', hostname: '', vcpus: 2 }, 3, ['name', 'hostname'])).toEqual([
      { name: 'web-1', hostname: '', vcpus: 2 },
      { name: 'web-2', hostname: '', vcpus: 2 },
      { name: 'web-3', hostname: '', vcpus: 2 },
    ])
  })
})
