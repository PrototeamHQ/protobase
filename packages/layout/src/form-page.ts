import { CreatePage, FieldInput } from './create-page'
import type { LayoutChildren, LayoutNode } from './node'

// A form template's page is a create page's tree without the create page's frame, so the same blocks, checks and
// engine draw both. An answer whose question no condition shows is sent empty.

/** A form template's `layout` as the tree that is checked, served and drawn. */
export const formPage = (layout: LayoutChildren): LayoutNode => CreatePage({ clearHidden: true, children: layout })

/** The tree of a form template without a layout: its fields, one under another. */
export const defaultFormPage = (fields: readonly string[]): LayoutNode => formPage(fields.map((source) => FieldInput({ source })))
