import type { LayoutValue } from '@protobase/layout'
import type { Style } from '../blocks'

// A block's `style` as React PDF takes it: the styles it names, from the sheets around it, nearest first, in the order
// it names them; one style as itself and several as a list, as an app writes `style={styles.page}` or `style={[a, b]}`.

/** The style sheets a block's names are looked up in: its page's, then its document's. */
export type Sheets = ReadonlyArray<Record<string, LayoutValue>>

/** The styles `names` names, after `lead`, such as a `Row`'s `flexDirection`; `undefined` for none. */
export const styleOf = (names: LayoutValue | undefined, sheets: Sheets, lead: Style[] = []): Style | Style[] | undefined => {
  const named = typeof names === 'string' ? names.split(/\s+/).filter((name) => name !== '') : []
  const styles = [...lead, ...named.map((name) => sheets.find((sheet) => Object.hasOwn(sheet, name))![name] as Style)]
  if (styles.length === 0) return
  return styles.length === 1 ? styles[0] : styles
}

/** The `fontFamily` a style sets, its last one where it is a list; `undefined` where it sets none, and the text inherits its parent's. */
export const familyOf = (style: Style | Style[] | undefined) => {
  const list = style === undefined ? [] : Array.isArray(style) ? style : [style]
  const family = list.findLast((item) => typeof item.fontFamily === 'string')?.fontFamily
  return typeof family === 'string' ? family : undefined
}
