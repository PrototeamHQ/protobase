import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isLayoutNode, type LayoutNode, type LayoutValue } from '@protobase/layout'
import type { FontSource } from '../blocks'
import { standardPrintable, type Coverage } from './printable'
import type { TextStyle } from './styles'

// A document's own fonts. React PDF registers fonts in one registry for the whole process, so each document's family
// is registered under a name of its own, its name and a hash of its files: two documents that name the same family
// with other files never print in each other's.

/** The fonts a document's root lists. */
export const documentFonts = (tree: LayoutNode): FontSource[] => (Array.isArray(tree.props.fonts) ? (tree.props.fonts as unknown as FontSource[]) : [])

/** Each family's name as registered, by the name the styles give it. */
export const scopedFamilies = (fonts: readonly FontSource[]): ReadonlyMap<string, string> => {
  const families = [...new Set(fonts.map((font) => font.family))]
  return new Map(
    families.map((family) => {
      const files = fonts.filter((font) => font.family === family).map((font) => [font.src, font.fontWeight ?? 'normal', font.fontStyle ?? 'normal'].join(' '))
      return [family, `${family} ${createHash('sha256').update(files.sort().join('\n')).digest('hex').slice(0, 12)}`]
    }),
  )
}

const isObject = (value: LayoutValue | undefined): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value) && !isLayoutNode(value)

// A sheet with each of the document's families named as registered
const scopedSheet = (sheet: Record<string, LayoutValue>, scoped: ReadonlyMap<string, string>) =>
  Object.fromEntries(
    Object.entries(sheet).map(([name, style]) => {
      if (!isObject(style) || typeof style.fontFamily !== 'string' || !scoped.has(style.fontFamily)) return [name, style]
      return [name, { ...style, fontFamily: scoped.get(style.fontFamily)! }]
    }),
  )

/** The tree with the families its style sheets name, the document's and each page's, named as registered. */
export const withScopedFamilies = (node: LayoutNode, scoped: ReadonlyMap<string, string>): LayoutNode => {
  if (scoped.size === 0) return node
  // An element in a prop, such as a `Show`'s fallback, has sheets of its own
  const inProp = (value: LayoutValue): LayoutValue => {
    if (Array.isArray(value)) return value.map(inProp)
    return isLayoutNode(value) && !value.custom ? withScopedFamilies(value, scoped) : value
  }
  const { styles } = node.props
  return {
    ...node,
    props: { ...Object.fromEntries(Object.entries(node.props).map(([name, value]) => [name, inProp(value)])), ...(isObject(styles) && { styles: scopedSheet(styles, scoped) }) },
    children: node.children.map((child) => (typeof child === 'string' || child.custom ? child : withScopedFamilies(child, scoped))),
  }
}

type Font = { hasGlyphForCodePoint(code: number): boolean }

// Each file read once per process, from its path or its https: address, with fontkit loaded on the first; one that could
// not be read is read again by the next drawing
const opened = new Map<string, Promise<Font>>()

const openFont = (src: string) => {
  const known = opened.get(src)
  if (known) return known
  const reading = (async () => {
    const bytes = src.startsWith('https://') ? new Uint8Array(await (await fetch(src)).arrayBuffer()) : await readFile(src)
    const { create } = await import('fontkit')
    const font = create(Buffer.from(bytes))
    return ('fonts' in font ? font.fonts[0]! : font) as Font
  })()
  opened.set(src, reading)
  reading.catch(() => opened.delete(src))
  return reading
}

/** React PDF's registry of fonts, which chooses the file of a family that prints a weight and a style. */
export type FontRegistry = {
  register(options: { family: string; fonts: Array<{ src: string; fontWeight?: FontSource['fontWeight']; fontStyle?: FontSource['fontStyle'] }> }): void
  getFont(face: { fontFamily: string; fontWeight?: number; fontStyle?: TextStyle['fontStyle'] }): { src: string }
}

// The weights a style may name, as React PDF reads them before it chooses a font
const weights: Record<string, number> = { thin: 100, hairline: 100, ultralight: 200, extralight: 200, light: 300, normal: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, ultrabold: 800, extrabold: 800, heavy: 900, black: 900 }

const weightOf = (weight: string | number) => (typeof weight === 'number' ? weight : (weights[weight.toLowerCase()] ?? Number.parseInt(weight, 10)))

/** What a text prints in the document's own fonts, registered with `registry`: the glyphs of the file its family, weight and style choose. */
export const fontCoverage = async (registry: FontRegistry, fonts: readonly FontSource[], scoped: ReadonlyMap<string, string>): Promise<Coverage> => {
  const files = new Map(await Promise.all(fonts.map(async ({ src }) => [src, await openFont(src)] as const)))
  const own = new Set(scoped.values())
  return ({ fontFamily, fontWeight, fontStyle }) => {
    if (fontFamily === undefined || !own.has(fontFamily)) return standardPrintable
    const { src } = registry.getFont({ fontFamily, ...(fontWeight !== undefined && { fontWeight: weightOf(fontWeight) }), ...(fontStyle !== undefined && { fontStyle }) })
    return (code) => files.get(src)!.hasGlyphForCodePoint(code)
  }
}

// The registered names, so each family is registered once per process
const registered = new Set<string>()

/** Registers the document's families with React PDF under their own names, those not registered yet. */
export const registerFonts = (registry: FontRegistry, fonts: readonly FontSource[], scoped: ReadonlyMap<string, string>) => {
  for (const [family, name] of scoped) {
    if (registered.has(name)) continue
    registry.register({ family: name, fonts: fonts.filter((font) => font.family === family).map(({ src, fontWeight, fontStyle }) => ({ src, ...(fontWeight !== undefined && { fontWeight }), ...(fontStyle !== undefined && { fontStyle }) })) })
    registered.add(name)
  }
}
