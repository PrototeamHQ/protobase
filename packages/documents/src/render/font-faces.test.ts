import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Font } from '@react-pdf/renderer'
import { describe, expect, it, vi } from 'vitest'
import { fontCoverage, registerFonts, scopedFamilies } from './fonts'

// Here a font file is a text of the characters the font has
vi.mock('fontkit', () => ({ create: (bytes: Buffer) => ({ hasGlyphForCodePoint: (code: number) => bytes.toString().includes(String.fromCodePoint(code)) }) }))

describe('fontCoverage', () => {
  it('reads the glyphs of the file that prints a weight and a style, not of every file of the family', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-faces-'))
    const face = async (name: string, characters: string) => {
      await writeFile(path.join(dir, name), characters)
      return { family: 'Faces', src: path.join(dir, name) }
    }
    const fonts = [await face('regular', 'A漢'), { ...(await face('bold', 'A')), fontWeight: 'bold' as const }, { ...(await face('italic', 'Aé')), fontStyle: 'italic' as const }]
    const scoped = scopedFamilies(fonts)
    registerFonts(Font, fonts, scoped)
    const coverage = await fontCoverage(Font, fonts, scoped)
    const prints = (character: string, style: object) => coverage({ fontFamily: scoped.get('Faces')!, ...style })(character.codePointAt(0)!)
    expect(prints('漢', {})).toBe(true)
    for (const fontWeight of ['bold', '700', 700, 'Black']) expect(prints('漢', { fontWeight })).toBe(false)
    expect([prints('漢', { fontStyle: 'italic' }), prints('é', { fontStyle: 'italic' }), prints('é', {})]).toEqual([false, true, false])
    expect(coverage({ fontFamily: 'Helvetica', fontWeight: 'bold' })('é'.codePointAt(0)!)).toBe(true)
    await rm(dir, { recursive: true })
  })
})
