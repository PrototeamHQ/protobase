import type { Locale } from '@protobase/schema/internal'
import { IntlMessageFormat } from 'intl-messageformat'
import { createElement, Fragment, type ReactNode } from 'react'
import { activeLocale, formatTag, setFallbackLocale } from './active-locale'
import type en from './en.json'
import type parts from './parts.en.json'

// The built-in texts, one ICU MessageFormat catalogue per language, keyed by area and then id. Every language has
// the English one's shape, which the types check. The texts of the parts a frame element draws (`@protobase/ui/frame`)
// sit in a catalogue of their own, parts.<locale>.json, so a frame's bundle holds only those.
export type Catalogue = typeof en & typeof parts
export type Namespace = keyof Catalogue
type PartsCatalogue = typeof parts

const partLoaders: Record<Locale, () => Promise<PartsCatalogue>> = {
  en: () => import('./parts.en.json', { with: { type: 'json' } }).then((module) => module.default),
  nl: () => import('./parts.nl.json', { with: { type: 'json' } }).then((module) => module.default),
}

// Each language's catalogue is a chunk of its own, so the app loads only those of the languages it shows.
const loaders: Record<Locale, () => Promise<Catalogue>> = {
  en: () => Promise.all([import('./en.json', { with: { type: 'json' } }), partLoaders.en()]).then(([module, partTexts]) => ({ ...module.default, ...partTexts })),
  nl: () => Promise.all([import('./nl.json', { with: { type: 'json' } }), partLoaders.nl()]).then(([module, partTexts]) => ({ ...module.default, ...partTexts })),
}

// Each language's texts by area: every area once its whole catalogue is in, else only those of what has been added.
const loaded: Partial<Record<Locale, Partial<Catalogue>>> = {}
const whole = new Set<Locale>()
const loading = new Map<Locale, Promise<void>>()
const loadingParts = new Map<Locale, Promise<void>>()

/** Puts a language's catalogue in place, for what has it at hand rather than loading it (`addAllCatalogues`). */
export const addCatalogue = (locale: Locale, catalogue: Catalogue) => {
  loaded[locale] = catalogue
  whole.add(locale)
}

/** Whether a language's texts are loaded, so the screens can be in it. */
export const textsLoaded = (locale: Locale) => whole.has(locale)

/**
 * Loads a language's built-in texts, once; the screens can be in it when it resolves. A load that fails, such as
 * offline, stays failed until the page loads again, so what waits for it shows the failure once rather than asking
 * again on every draw.
 */
export const loadTexts = (locale: Locale): Promise<void> => {
  if (textsLoaded(locale)) return Promise.resolve()
  const pending = loading.get(locale) ?? loaders[locale]().then((catalogue) => addCatalogue(locale, catalogue))
  loading.set(locale, pending)
  return pending
}

/**
 * Loads a language's built-in texts and draws the app's pieces in it, for a host's own page that draws them outside the
 * app, which awaits it before it renders them; the app picks its language itself.
 */
export const showTextsIn = async (locale: Locale) => {
  await loadTexts(locale)
  setFallbackLocale(locale)
}

/**
 * Loads only the texts of the parts a frame element draws, in a language, and draws them in it: what `@protobase/ui/frame`
 * gives a frame's page, which awaits it before it renders them. Its bundle holds no other texts.
 */
export const showPartTextsIn = async (locale: Locale) => {
  if (!textsLoaded(locale)) {
    const pending = loadingParts.get(locale) ?? partLoaders[locale]().then((partTexts) => void (loaded[locale] = { ...loaded[locale], ...partTexts }))
    loadingParts.set(locale, pending)
    await pending
  }
  setFallbackLocale(locale)
}

/** A loaded language's catalogue. */
export const catalogue = (locale: Locale): Catalogue => {
  if (!textsLoaded(locale)) throw new Error(`The ${locale} texts are not loaded: await loadTexts('${locale}') first`)
  return loaded[locale] as Catalogue
}

/** A value a text names: a number picks the plural and is written for the active locale. */
export type MessageValue = string | number | boolean | Date

// The tags every text may use: `<lower>{label}</lower>` writes the label in lower case.
const tags = { lower: (chunks: unknown[]) => chunks.join('').toLowerCase() }

// One compiled format per text and language, so its size is bounded by the catalogues.
const compiled = new Map<string, IntlMessageFormat>()

const formatOf = (namespace: Namespace, id: string) => {
  const locale = activeLocale()
  const key = `${locale}\0${namespace}\0${id}`
  const cached = compiled.get(key)
  if (cached) return cached
  const texts = loaded[locale]?.[namespace] as Record<string, string> | undefined
  if (texts === undefined) throw new Error(`The ${locale} texts are not loaded: await loadTexts('${locale}') first`)
  const source = texts[id]
  if (source === undefined) throw new Error(`No text ${namespace}.${id} in ${locale}`)
  const format = new IntlMessageFormat(source, formatTag())
  compiled.set(key, format)
  return format
}

/**
 * An area's built-in texts: the lookup returns the one for the active locale, `text('search')` or
 * `text('rows', { count: 3 })`, and `text.rich` the same with React nodes among the values.
 */
export const messages = <N extends Namespace>(namespace: N) => {
  type Id = keyof Catalogue[N] & string
  const text = (id: Id, values?: Record<string, MessageValue>) => formatOf(namespace, id).format({ ...values, ...tags }) as string
  text.rich = (id: Id, values: Record<string, MessageValue | ReactNode>): ReactNode => {
    const parts = formatOf(namespace, id).format<ReactNode>({ ...values, ...tags })
    return Array.isArray(parts) ? createElement(Fragment, null, ...parts) : parts
  }
  return text
}
