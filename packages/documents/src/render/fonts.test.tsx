/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Document, Page } from '../blocks'
import { scopedFamilies, withScopedFamilies } from './fonts'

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
})
