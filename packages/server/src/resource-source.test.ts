import { describe, expect, it } from 'vitest'
import { translations } from '@protobase/layout'
import { configExports } from './resource-source'

describe('configExports translations', () => {
  it('loads texts from locales/ and ignores an exported translations() value', () => {
    const exported = translations({ en: { legacy: 'Old' } })
    expect(configExports({ texts: exported }).translations).toBeUndefined()

    const fromLocales = configExports({
      texts: exported,
      'locales/': { kind: 'locales', languages: { en: { translation: { title: 'Hello' } } } },
    })
    expect(fromLocales.translations?.languages).toEqual({ en: { title: 'Hello' } })
  })
})
