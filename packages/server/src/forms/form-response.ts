import type { LayoutNode } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import type { Deps } from '../deps'
import { readerTexts, textsLanguage, translatedView } from '../meta-texts'
import { pruneView } from '../view-access'
import type { ServedForm } from './check-forms'

// What the page needs to draw the form, and nothing more: the fields as `/meta` would give them, with their hints, the
// form as a create page's tree, and the texts it names, in the visitor's language.
export const formResponse = ({ translations, locale }: Pick<Deps, 'translations' | 'locale'>, { template, sourced, fields, model, view, tree }: ServedForm, preferred: readonly string[]) => {
  const pruned = pruneView(view, model, { [model.name]: model })
  const shown: ViewModel = { resource: view.resource, ...(view.names && { names: view.names }), fields: pruned.fields, filters: [], layout: [], actions: [], createPage: tree as LayoutNode & BlockElementModel }
  const language = textsLanguage(translations, preferred, locale)
  const translated = translations && language ? { view: translatedView(shown, translations, language), texts: readerTexts(translations, language, [], [shown]) } : { view: shown }
  return { name: template.name, access: template.access, ...(sourced && { answersByQuestion: true }), ...(sourced?.version !== undefined && { version: sourced.version }), ...(template.title !== undefined && { title: template.title }), fields, thanks: template.thanks, resource: model, ...translated }
}
