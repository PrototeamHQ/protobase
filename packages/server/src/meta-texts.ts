import { formatText, inNamespace, isTrans, readerLanguage, transKeys, type DialogModel, type PageModel, type ReaderTexts, type Translations } from '@protobase/layout'
import type { ActionModel, FieldViewModel, LayoutItemModel, ResourceModel, ViewModel } from '@protobase/schema'
import { layoutItems } from '@protobase/schema/internal'

// The app's own texts for one reader: their language, the messages the pages and record blocks they see name, and the
// labels of the views in that language, keyed by where each sits in the config.

/** The reader's language of the app's translations: the app's fixed one, else the best of theirs, else English or the first. */
export const textsLanguage = (translations: Translations | undefined, preferred: readonly string[], fixed?: string) => (translations ? readerLanguage(Object.keys(translations.languages), preferred, fixed) : undefined)

/** The block trees of a view's record page, its tabs' too, its focus tree and its create page's. */
export const blockTrees = (view: ViewModel) => [
  ...layoutItems(view.layout).flatMap((item) => (item.kind === 'blocks' ? [item.tree as PageModel['tree']] : [])),
  ...(view.record && 'tree' in view.record ? [view.record.tree as PageModel['tree']] : []),
  ...(view.createPage ? [view.createPage as PageModel['tree']] : []),
]

/**
 * The messages a reader's pages, account page, record pages' blocks and dialogs name, in their language; with a dialog,
 * every `errors.<code>` too, which words the errors its form shows.
 */
export const readerTexts = (translations: Translations, language: string, pages: readonly PageModel[], views: readonly ViewModel[], dialogs: readonly DialogModel[] = []): ReaderTexts => {
  const messages = translations.languages[language] ?? {}
  const errorKeys = dialogs.length > 0 ? Object.keys(messages).filter((key) => key.startsWith('errors.')) : []
  const keys = new Set([...pages.flatMap((page) => transKeys(page.tree)), ...views.flatMap((view) => blockTrees(view).flatMap(transKeys)), ...dialogs.flatMap((dialog) => transKeys(dialog.tree)), ...errorKeys])
  return { locale: language, messages: Object.fromEntries([...keys].flatMap((key) => (Object.hasOwn(messages, key) ? [[key, messages[key]!]] : []))) }
}

/** Every message of one namespace in a language, which the app's own components read; `undefined` when it has none. */
export const namespaceTexts = (translations: Translations, language: string, namespace: string): ReaderTexts | undefined => {
  const own = Object.entries(translations.languages[language] ?? {}).filter(([key]) => inNamespace(namespace, key))
  return own.length > 0 ? { locale: language, messages: Object.fromEntries(own) } : undefined
}

/** A page with its title in the reader's language, when the tree's title is a `<Trans>`, so the sidebar names it so too. */
export const translatedPage = (page: PageModel, texts: ReaderTexts): PageModel => {
  const title = page.tree.props.title
  if (!isTrans(title) || typeof title.props.i18nKey !== 'string') return page
  const values = title.props.values
  return { ...page, title: formatText(texts, title.props.i18nKey, typeof values === 'object' && values !== null && !Array.isArray(values) ? values : {}) }
}

const keyed = (all: Readonly<Record<string, string>>, locale: string) => (key: string, given: string) => (Object.hasOwn(all, key) ? formatText({ locale, messages: all }, key) : given)

/**
 * A resource with its checks' labels in the reader's language, `resources.<name>.checks.<check>.label`, as the message
 * itself: the app fills in its `{field}` values from the record it shows. A label the translations leave out stays as
 * the config writes it.
 */
export const translatedResource = (model: ResourceModel, translations: Translations, language: string): ResourceModel => {
  if (!model.checks) return model
  const messages = translations.languages[language] ?? {}
  const label = (name: string, given: string) => messages[`resources.${model.name}.checks.${name}.label`] ?? given
  return { ...model, checks: Object.fromEntries(Object.entries(model.checks).map(([name, check]) => [name, { ...check, label: label(name, check.label) }])) }
}

/**
 * A view with the labels the app's translations give it in the reader's language, keyed by its resource:
 * `resources.<name>.names.singular` and `.plural`, `.help`, `.fields.<field>.label`, `.help`, `.iconLabel`, `.values.<value>` and `.descriptions.<value>`,
 * `.layout.<index>.title`, `.help` and `.empty` (a tab's own items under `.layout.<index>.items.<index>`), and `.actions.<action>.label` and `.confirm`. A label the
 * translations leave out stays as the config writes it.
 */
export const translatedView = (view: ViewModel, translations: Translations, language: string): ViewModel => {
  const text = keyed(translations.languages[language] ?? {}, language)
  const at = `resources.${view.resource}`
  const field = (prefix: string, hints: FieldViewModel): FieldViewModel => ({
    ...hints,
    ...(hints.label !== undefined && { label: text(`${prefix}.label`, hints.label) }),
    ...(hints.help !== undefined && { help: text(`${prefix}.help`, hints.help) }),
    ...(hints.iconLabel !== undefined && { iconLabel: text(`${prefix}.iconLabel`, hints.iconLabel) }),
    ...(hints.valueLabels && { valueLabels: Object.fromEntries(Object.entries(hints.valueLabels).map(([value, label]) => [value, text(`${prefix}.values.${value}`, label)])) }),
    ...(hints.valueDescriptions && { valueDescriptions: Object.fromEntries(Object.entries(hints.valueDescriptions).map(([value, description]) => [value, text(`${prefix}.descriptions.${value}`, description)])) }),
  })
  const item = (prefix: string, shown: LayoutItemModel): LayoutItemModel => {
    const texts = shown as { title?: string; help?: string; empty?: string; items?: LayoutItemModel[] }
    return {
      ...shown,
      ...(texts.items && { items: texts.items.map((inner, index) => item(`${prefix}.items.${index}`, inner)) }),
      ...(texts.title !== undefined && { title: text(`${prefix}.title`, texts.title) }),
      ...(texts.help !== undefined && { help: text(`${prefix}.help`, texts.help) }),
      ...(texts.empty !== undefined && { empty: text(`${prefix}.empty`, texts.empty) }),
    } as LayoutItemModel
  }
  const action = (prefix: string, shown: ActionModel): ActionModel => ({ ...shown, label: text(`${prefix}.label`, shown.label), ...(shown.confirm !== undefined && { confirm: text(`${prefix}.confirm`, shown.confirm) }) })
  return {
    ...view,
    ...(view.names && { names: { singular: text(`${at}.names.singular`, view.names.singular), plural: text(`${at}.names.plural`, view.names.plural) } }),
    ...(view.help !== undefined && { help: text(`${at}.help`, view.help) }),
    fields: Object.fromEntries(Object.entries(view.fields).map(([name, hints]) => [name, field(`${at}.fields.${name}`, hints)])),
    layout: view.layout.map((shown, index) => item(`${at}.layout.${index}`, shown)),
    actions: view.actions.map((shown) => action(`${at}.actions.${shown.name}`, shown)),
  }
}
