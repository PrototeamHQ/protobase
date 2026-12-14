/** @jsxImportSource @protobase/layout */
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Show } from '@protobase/layout'
import { Font } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'
import { Document, Page } from '../blocks'
import { fontCoverage, registerFonts, scopedFamilies, withScopedFamilies } from './fonts'

const noto = [
  { family: 'Noto', src: '/fonts/NotoSans-Regular.ttf' },
  { family: 'Noto', src: '/fonts/NotoSans-Bold.ttf', fontWeight: 'bold' as const },
]

describe('scopedFamilies', () => {
  it('names each family after its files, so two documents with other files of one family never share it', () => {
    const own = scopedFamilies(noto).get('Noto')!
    expect(own).toMatch(/^Noto [0-9a-f]{12}$/)
    expect(scopedFamilies([...noto].reverse()).get('Noto')).toBe(own)
    expect(scopedFamilies([{ family: 'Noto', src: '/other/NotoSans.ttf' }]).get('Noto')).not.toBe(own)
  })
})

describe('withScopedFamilies', () => {
  it("renames the family in the document's and its pages' style sheets, and no other", () => {
    const scoped = new Map([['Noto', 'Noto 1a2b']])
    const tree = withScopedFamilies(
      <Document resource="invoices" styles={{ body: { fontFamily: 'Noto' }, mono: { fontFamily: 'Courier' } }}>
        <Page styles={{ heading: { fontFamily: 'Noto', fontSize: 14 } }} />
      </Document>,
      scoped,
    )
    expect(tree.props.styles).toEqual({ body: { fontFamily: 'Noto 1a2b' }, mono: { fontFamily: 'Courier' } })
    expect((tree.children[0] as typeof tree).props.styles).toEqual({ heading: { fontFamily: 'Noto 1a2b', fontSize: 14 } })
  })

  it("renames it in the sheets of a Show's fallback", () => {
    const page = <Page styles={{ body: { fontFamily: 'Noto' } }} />
    const tree = withScopedFamilies(<Document resource="invoices"><Show when="number = 1" fallback={page} /></Document>, new Map([['Noto', 'Noto 1a2b']]))
    const show = tree.children[0] as typeof tree
    expect((show.props.fallback as typeof tree).props.styles).toEqual({ body: { fontFamily: 'Noto 1a2b' } })
  })
})

describe('fontCoverage', () => {
  it('reads a font again after a read that failed', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-fonts-'))
    const fonts = [{ family: 'Late', src: path.join(dir, 'late.ttf') }]
    const scoped = scopedFamilies(fonts)
    registerFonts(Font, fonts, scoped)
    await expect(fontCoverage(Font, fonts, scoped)).rejects.toThrow('ENOENT')
    await copyFile(createRequire(import.meta.url).resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'), fonts[0]!.src)
    const prints = (await fontCoverage(Font, fonts, scoped))({ fontFamily: scoped.get('Late')! })
    expect(prints('A'.codePointAt(0)!)).toBe(true)
    await rm(dir, { recursive: true })
  })
})
