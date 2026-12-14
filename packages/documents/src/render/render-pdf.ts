import type { LayoutNode } from '@protobase/layout'
import { HttpProblem, type DocumentData, type DocumentRenderer } from '@protobase/server'
import type { ReactElement } from 'react'
import { drawDocument } from './draw'
import { documentFonts, fontCoverage, registerFonts, scopedFamilies, withScopedFamilies } from './fonts'
import { unprintable } from './printable'

/** React PDF's renderer, loaded on the first document drawn, so a server that draws none never loads it. */
const loadRenderer = () => import('@react-pdf/renderer')

/**
 * Draws a `Document` tree as a PDF with React PDF. A text one of its fonts cannot print rejects with a 422 problem
 * naming the character, before anything is drawn.
 */
export const renderPdf = async (tree: LayoutNode, data: DocumentData): Promise<Uint8Array<ArrayBuffer>> => {
  const fonts = documentFonts(tree)
  const scoped = scopedFamilies(fonts)
  const { element, printed } = await drawDocument(withScopedFamilies(tree, scoped), data)
  const { Font, renderToBuffer } = await loadRenderer()
  registerFonts(Font, fonts, scoped)
  const missing = unprintable(printed, await fontCoverage(Font, fonts, scoped))
  if (missing) throw new HttpProblem(422, 'unprintable-text', 'Unprocessable Content', `The document cannot print "${missing.character}" in "${missing.text}": its font does not have it`, missing)
  // A Node `Buffer` may be a view into a shared pool; a copy of its own is a plain `Uint8Array` over an `ArrayBuffer`.
  return new Uint8Array(await renderToBuffer(element as ReactElement<never>))
}

/** The renderer of `Document` trees as PDFs, which `documents.renderers: ['@protobase/documents/server']` registers. */
export const pdfRenderer: DocumentRenderer = { root: 'Document', type: 'application/pdf', extension: 'pdf', render: renderPdf }
