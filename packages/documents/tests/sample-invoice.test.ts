import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { evaluateCondition, parseCondition, scopeValue, type ValueScope } from '@protobase/layout'
import type { DocumentData } from '@protobase/server'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { definePdf } from '../src/pdf'
import { renderPdf } from '../src/render/render-pdf'
import { handWrittenInvoice } from './sample-invoice/hand-written'
import { sampleInvoice, sampleLines, sampleRecord } from './sample-invoice/invoice'

// The sample invoice's pages as images, pixel for pixel as React PDF drew them and pdf.js rasterises them, both at the
// versions the lockfile pins, against the images in sample-invoice/. A change that moves one pixel of a document fails
// it. `DOCUMENT_SNAPSHOT=record` writes the images anew; record them on linux x64, as CI runs.

const record = process.env.DOCUMENT_SNAPSHOT === 'record'
const folder = path.join(import.meta.dirname, 'sample-invoice')
const standardFonts = `${path.join(path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts')}/`

const data: DocumentData = {
  scope: { stack: [], root: sampleRecord },
  rows: (pointer) => (pointer === '/children/0/children/2/children/0' ? sampleLines : []),
  value: async (at, scope) => scopeValue(scope, at),
  holds: async (when: string, scope: ValueScope) => {
    const parsed = parseCondition(when)
    return parsed.ok && evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((at) => [at, scopeValue(scope, at)])))
  },
}

// Each page as RGBA pixels at 1.5 times its size in points
const pageImages = async (bytes: Uint8Array) => {
  const loading = getDocument({ data: bytes, standardFontDataUrl: standardFonts, useSystemFonts: false })
  const pdf = await loading.promise
  const pages = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number)
    const viewport = page.getViewport({ scale: 1.5 })
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await page.render({ canvas: canvas as never, canvasContext: canvas.getContext('2d') as never, viewport }).promise
    pages.push(canvas)
  }
  await loading.destroy()
  return pages
}

const pixels = (canvas: { width: number; height: number; getContext(kind: '2d'): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } }) =>
  Buffer.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data)

describe('the sample invoice', () => {
  it('draws the pages it drew when its images were recorded', async () => {
    const pages = await pageImages(await renderPdf(sampleInvoice, data))
    expect(pages).toHaveLength(1)
    for (const [index, page] of pages.entries()) {
      const file = path.join(folder, `page-${index + 1}.png`)
      if (record) await writeFile(file, await page.encode('png'))
      const recorded = await loadImage(await readFile(file))
      const canvas = createCanvas(recorded.width, recorded.height)
      canvas.getContext('2d').drawImage(recorded, 0, 0)
      expect([page.width, page.height]).toEqual([recorded.width, recorded.height])
      expect(pixels(page).equals(pixels(canvas)), `page ${index + 1} differs from ${file}`).toBe(true)
    }
  }, 30_000)

  it("draws the pixels of the same invoice written by hand with React PDF's components", async () => {
    const declared = await pageImages(await renderPdf(sampleInvoice, data))
    const handWritten = await pageImages(await definePdf({ name: 'invoice', component: () => handWrittenInvoice }).render({}))
    expect(declared.map((page) => [page.width, page.height])).toEqual(handWritten.map((page) => [page.width, page.height]))
    for (const [index, page] of declared.entries()) expect(pixels(page).equals(pixels(handWritten[index]!)), `page ${index + 1} differs`).toBe(true)
  }, 30_000)
})
