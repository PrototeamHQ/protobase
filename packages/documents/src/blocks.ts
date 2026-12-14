import { defineBlock, type LayoutChildren } from '@protobase/layout'

// The blocks a document draws, each one React PDF element: written with `/** @jsxImportSource @protobase/layout */`,
// they compile to plain data, as a page's blocks do. A document reads its records with the layout blocks that read
// them (`ReferenceField`, `ReferenceManyField` with `RecordsIterator`, `RecordCard`), shows parts with `Show` and
// `Switch`, and writes values with the field components, each drawing no element of its own.

/** A style's properties, as React PDF takes them, such as `{ fontSize: 10, borderBottom: '0.75pt solid #8c8c8c' }`. */
export type Style = Record<string, string | number>

/** Styles by name, as React PDF's `StyleSheet.create` takes them, which a block's `style` names: `{ heading: { fontSize: 14 } }`. */
export type StyleSheet = Record<string, Style>

/** Names of a style sheet's styles, separated by spaces as class names are, applied in that order: `"heading factHeading"`. */
export type StyleNames = string

/**
 * A font the document's styles may name as their `fontFamily`, from a TrueType or OpenType file: `src` is its absolute
 * path on the server, or an `https:` URL.
 */
export type FontSource = { family: string; src: string; fontWeight?: number | 'normal' | 'bold'; fontStyle?: 'normal' | 'italic' }

/**
 * The document's root, React PDF's `Document`: the `resource` of the record it is drawn for, the file's `title` and
 * `filename`, with `{{path}}`s of the record, the `stored` file field served once it holds a file, the `styles` every
 * page reads, and the `fonts` they may name.
 */
export type DocumentProps = { resource: string; title?: string; author?: string; subject?: string; filename?: string; stored?: string; language?: string; styles?: StyleSheet; fonts?: FontSource[]; children?: LayoutChildren }

/** A page, React PDF's `Page`, running onto more pages as its content needs; its `styles` add to the document's. */
export type PageProps = { size?: string; orientation?: 'portrait' | 'landscape'; style?: StyleNames; styles?: StyleSheet; wrap?: boolean; children?: LayoutChildren }

/**
 * A part of the page, React PDF's `View`: `wrap={false}` keeps it whole on one page, `fixed` repeats it on every page.
 */
export type BoxProps = { style?: StyleNames; wrap?: boolean; fixed?: boolean; children?: LayoutChildren }

/** A line of text, React PDF's `Text`, of text, field components and `Text`s; it draws nothing when all of it is empty. */
export type TextProps = { style?: StyleNames; wrap?: boolean; fixed?: boolean; children?: LayoutChildren }

/** A text across every page, such as DRAFT: a fixed `View` (`style`) around a `Text` (`textStyle`), over what is drawn before it. */
export type WatermarkProps = { style?: StyleNames; textStyle?: StyleNames; children?: LayoutChildren }

/** The page's number, `format` with `{page}` and `{pages}` filled, such as `"{page} / {pages}"`; `fixed` repeats it on every page. */
export type PageNumberProps = { format: string; style?: StyleNames; fixed?: boolean }

export const Document = defineBlock<DocumentProps>('Document', false)
export const Page = defineBlock<PageProps>('Page', false)
export const Box = defineBlock<BoxProps>('Box', false)
/** A `Box` whose children sit side by side: a `View` with `flexDirection: 'row'` before its own styles. */
export const Row = defineBlock<BoxProps>('Row', false)
/** A `Box` whose children sit one under another: a `View` with `flexDirection: 'column'` before its own styles. */
export const Column = defineBlock<BoxProps>('Column', false)
export const Text = defineBlock<TextProps>('Text', false)
export const Watermark = defineBlock<WatermarkProps>('Watermark', false)
export const PageNumber = defineBlock<PageNumberProps>('PageNumber', false)
