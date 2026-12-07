/** @jsxImportSource @protobase/layout */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { Page } from './blocks'
import { inNamespace, namespacedKey } from './text-namespaces'
import { localeTranslations, mergeTranslations, Trans, type LocaleKeysIn, type NamespaceKeyIn, type NamespacesIn, transKeys, translationProblems, translations } from './translations'

describe('namespacedKey', () => {
  it("keeps a namespace's key as <ns>:<key> and the default namespace's bare", () => {
    expect(namespacedKey('invoices', 'send.title')).toBe('invoices:send.title')
    expect(namespacedKey(undefined, 'today.title')).toBe('today.title')
    expect(namespacedKey('translation', 'today.title')).toBe('today.title')
    expect(namespacedKey(undefined, 'translation:today.title')).toBe('today.title')
  })

  it('lets a key that names its own namespace keep it', () => {
    expect(namespacedKey('invoices', 'common:save')).toBe('common:save')
  })

  it('tells which namespace a stored key is in', () => {
    expect(inNamespace('invoices', 'invoices:send.title')).toBe(true)
    expect(inNamespace('invoices', 'invoicesx:send.title')).toBe(false)
    expect(inNamespace('translation', 'today.title')).toBe(true)
    expect(inNamespace('translation', 'invoices:send.title')).toBe(false)
  })
})

describe('localeTranslations', () => {
  const languages = {
    en: { translation: { today: { title: 'Today' } }, invoices: { send: { title: 'Send {number}' } } },
    nl: { translation: { today: { title: 'Vandaag' } }, invoices: { send: { title: 'Verstuur {number}' } } },
  }

  it("keys each namespace's texts by <ns>:<key> and the default namespace's bare", () => {
    expect(localeTranslations(languages).languages.nl).toEqual({ 'today.title': 'Vandaag', 'invoices:send.title': 'Verstuur {number}' })
  })

  it("refuses a namespace one language lacks, as translations() refuses a missing key", () => {
    expect(() => localeTranslations({ en: languages.en, nl: { translation: languages.nl.translation } })).toThrow(/nl lacks "invoices:send.title", which en has/)
  })

  it('merges with an exported translations(), refusing a key given twice', () => {
    const merged = mergeTranslations([translations({ en: { older: 'Older' }, nl: { older: 'Ouder' } }), localeTranslations(languages)])
    expect(merged?.languages.en).toEqual({ older: 'Older', 'today.title': 'Today', 'invoices:send.title': 'Send {number}' })
    expect(() => mergeTranslations([translations({ en: { today: { title: 'Today' } }, nl: { today: { title: 'Vandaag' } } }), localeTranslations(languages)])).toThrow(/give "today.title" twice/)
    expect(() => mergeTranslations([translations({ en: { older: 'Older' } }), localeTranslations(languages)])).toThrow(/en lacks|nl lacks/)
  })
})

describe('a <Trans> of a namespace', () => {
  it('keeps its key with the namespace, by ns or in the key, so the checks and /meta read it as any key', () => {
    const tree = (
      <Page title={<Trans ns="invoices" i18nKey="send.title" values={{ number: 1 }} />}>
        <Trans i18nKey="invoices:send.title" values={{ number: 2 }} />
        <Trans i18nKey="today.title" />
      </Page>
    )
    expect(transKeys(tree)).toEqual(['invoices:send.title', 'today.title'])
    expect((tree.props.title as { props: Record<string, unknown> }).props).toEqual({ i18nKey: 'invoices:send.title', values: { number: 1 } })
    const texts = localeTranslations({ en: { translation: { today: { title: 'Today' } }, invoices: { send: { title: 'Send {number}' } } } })
    expect(translationProblems([{ at: 'Page "x"', tree }], texts)).toEqual([])
    expect(translationProblems([{ at: 'Page "x"', tree: <Trans ns="invoices" i18nKey="today.title" /> }], texts)).toEqual(['Page "x": <Trans i18nKey="invoices:today.title">: no language has "invoices:today.title"'])
  })
})

describe('the keys of texts by namespace', () => {
  it("type a namespace's keys as <ns>:<key> and the default namespace's bare", () => {
    expectTypeOf<LocaleKeysIn<{ translation: { today: { title: string } }; invoices: { send: { title: string; lines: string } } }>>().toEqualTypeOf<'today.title' | 'invoices:send.title' | 'invoices:send.lines'>()
  })

  it("count an exported translations()'s keys as the default namespace's, beside locales/", () => {
    type Locales = { translation: { today: { title: string } }; invoices: { send: { title: string } } }
    expectTypeOf<NamespacesIn<{ invoices: { send: { title: string } } }, 'old.title'>>().toEqualTypeOf<'invoices' | 'translation'>()
    expectTypeOf<NamespacesIn<{ invoices: { send: { title: string } } }, never>>().toEqualTypeOf<'invoices'>()
    expectTypeOf<NamespaceKeyIn<Locales, 'old.title', 'translation'>>().toEqualTypeOf<'today.title' | 'old.title'>()
    expectTypeOf<NamespaceKeyIn<{ invoices: { send: { title: string } } }, 'old.title', 'translation'>>().toEqualTypeOf<'old.title'>()
    expectTypeOf<NamespaceKeyIn<Locales, 'old.title', 'invoices'>>().toEqualTypeOf<'send.title'>()
  })
})
