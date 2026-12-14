import type { Printed } from './draw'
import type { TextStyle } from './styles'

// What the fonts can print: the PDF's standard fonts write Windows-1252, the Western European letters, and React PDF
// prints any other character wrongly rather than failing, so every text a document prints is checked before it draws;
// a font of the document's own prints what its glyph table has.

/** The characters Windows-1252 has between 0x80 and 0x9F; around them it is Latin-1's printable range. */
const windows1252Extras = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ')

// Characters React PDF writes as another the standard fonts have: the hyphens U+2010 and U+2011 as `-`, and the narrow
// no-break space U+202F, which French numbers are grouped with, as a space
const aliases = new Set([0x2010, 0x2011, 0x202f])

/** Whether the standard fonts print the character at `code`. */
export const standardPrintable = (code: number) => (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || windows1252Extras.has(String.fromCodePoint(code)) || aliases.has(code)

/** Whether a text of `style` prints a code point: one of the document's own fonts by its glyphs; any other is a standard font. */
export type Coverage = (style: TextStyle) => (code: number) => boolean

/** The first character a text is printed in a font that lacks, with that text; `undefined` when all of it prints. */
export const unprintable = (printed: readonly Printed[], coverage: Coverage) => {
  for (const { text, style } of printed) {
    const prints = coverage(style)
    // A line break only breaks the line, and no font needs a glyph for it
    const character = [...text].find((each) => each !== '\n' && !prints(each.codePointAt(0)!))
    if (character !== undefined) return { character, text }
  }
}
