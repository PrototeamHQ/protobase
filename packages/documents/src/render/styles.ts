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

/** The styles that decide what a text prints, its face and its letters, each inherited where an element sets none. */
export type TextStyle = { fontFamily?: string; fontWeight?: string | number; fontStyle?: 'normal' | 'italic' | 'oblique'; textTransform?: string }

const textProperties = ['fontFamily', 'fontWeight', 'fontStyle', 'textTransform']

/** The text styles inside an element of `style`: those it sets, the last one where it is a list, over the `inherited`. */
export const textStyleOf = (style: Style | Style[] | undefined, inherited: TextStyle): TextStyle => {
  const own = Object.assign({}, ...(style === undefined ? [] : [style].flat())) as Style
  return { ...inherited, ...Object.fromEntries(Object.entries(own).filter(([name]) => textProperties.includes(name))) }
}

/** `text` as React PDF prints it with a style's `textTransform`. */
export const transformed = (text: string, { textTransform }: TextStyle) => {
  switch (textTransform) {
    case 'uppercase':
      return text.toUpperCase()
    case 'lowercase':
      return text.toLowerCase()
    case 'capitalize':
      return text.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase())
    case 'upperfirst':
      return text.charAt(0).toUpperCase() + text.slice(1)
    default:
      return text
  }
}
