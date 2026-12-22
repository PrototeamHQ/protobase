import type { ResourceModel, ViewModel } from '@protobase/schema'
import { FieldInput, Section } from './create-page'
import { createSections, type CreateSectionTitles } from './create-sections'
import type { LayoutNode } from './node'

/**
 * The create form a view's sections describe, as a tree: a `CreatePage` holding a `Section` per section of the fields a
 * new record takes, each field a `FieldInput`. It is the built-in create form: the server serves it in `/meta` for a
 * view without a tree of its own, and in place of an empty `<CreatePage />`, keeping that one's `props`, and an app
 * starts from it to write one. `titles` name the sections the view does not give, in the reader's language.
 */
export const defaultCreatePage = (model: ResourceModel, view: ViewModel | undefined, titles: CreateSectionTitles, props: LayoutNode['props'] = {}): LayoutNode => ({
  type: 'CreatePage',
  props,
  children: createSections(model, view, titles).map((section) =>
    Section({ title: section.title, ...(section.help !== undefined && { help: section.help }), children: section.fields.map((source) => FieldInput({ source })) }),
  ),
})
