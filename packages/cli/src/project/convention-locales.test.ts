import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { conventionConfig } from './convention'
import { localeFiles } from './convention-files'

describe('locales/<lng>/<ns>.json', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-locales-'))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const touch = async (file: string) => {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await writeFile(path.join(dir, file), '{}')
  }

  it('finds each language folder and namespace file in name order, and nothing else', async () => {
    await Promise.all(['locales/nl/invoices.json', 'locales/en/translation.json', 'locales/en/invoices.json', 'locales/en/notes.md', 'locales/readme.json'].map(touch))
    expect(localeFiles(dir).map(({ language, namespace }) => `${language}/${namespace}`)).toEqual(['en/invoices', 'en/translation', 'nl/invoices'])
  })

  it('finds none without a locales folder', () => {
    expect(localeFiles(dir)).toEqual([])
  })

  it('adds them to the config module by language and namespace, a JSON module read by its default export', () => {
    const send = { send: { title: 'Send' } }
    const config = conventionConfig({}, [], [], [['en', 'invoices', { default: send }], ['nl', 'invoices', { send: { title: 'Verstuur' } }]])
    expect(config['locales/']).toEqual({ kind: 'locales', languages: { en: { invoices: send }, nl: { invoices: { send: { title: 'Verstuur' } } } } })
    expect(conventionConfig({}, [])).toEqual({})
  })
})
