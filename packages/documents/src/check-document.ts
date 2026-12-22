import { blockProblems, browserStateProblems, isLayoutNode, walkTree, type LayoutChild, type LayoutNode, type LayoutValue } from '@protobase/layout'
import { drawingProblems, drawingTypes, sheetOf } from './drawing-specs'

// A document's tree, checked as the config loads: a `Document` root holding its pages, each drawing block where React
// PDF takes it, text only in a `Text`, the layout blocks it reads and shows records with, each checked as a page checks
// it, and every style a block names in the sheets around it. Its paths are checked against the models as the server starts.

/** The layout blocks a document takes: each draws no element of its own, only what it reads or shows. */
export const layoutBlocks: ReadonlySet<string> = new Set(['Show', 'Switch', 'Match', 'LinkedRecord', 'RelatedList', 'RecordRepeater', 'RecordCard', 'TextField', 'NumberField', 'DateField', 'DateRangeField'])

/** The blocks that run inline in a `Text`: the field components. */
const inlineBlocks: ReadonlySet<string> = new Set(['TextField', 'NumberField', 'DateField', 'DateRangeField'])

/** Where an element sits: inside a page, inside a text, where a `Match` may not stand, and the style sheets it may name, nearest first. */
type Place = { path: string; page: boolean; text: boolean; noMatch: boolean; sheets: Record<string, LayoutValue>[] }

const childPath = (path: string, child: LayoutNode) => `${path} › <${child.type}>`

// What a `Show` or `Switch` draws in its place when no condition holds: a text, an element or a list of them
const fallbackOf = ({ props: { fallback } }: LayoutNode): LayoutChild[] =>
  (Array.isArray(fallback) ? fallback : [fallback]).filter((child) => typeof child === 'string' || isLayoutNode(child))

const styleProblems = (node: LayoutNode, sheets: Place['sheets']): string[] =>
  ['style', 'textStyle'].flatMap((prop) => {
    const names = node.props[prop]
    if (typeof names !== 'string') return []
    return names
      .split(/\s+/)
      .filter((name) => name !== '' && !sheets.some((sheet) => Object.hasOwn(sheet, name)))
      .map((name) => `"${prop}" names "${name}", which no style sheet of its page or document has`)
  })

// Where a block of the document may sit, by what it draws
const placeProblems = (node: LayoutNode, place: Place): string[] => {
  if (node.type === 'Document') return ['<Document> is only allowed as the root']
  if (node.type === 'Match' && place.noMatch) return ['<Match> sits only in a <Switch>']
  if (node.type === 'Page') return place.page ? ['<Page> holds no page; put each page directly in the <Document>'] : []
  if (!place.page && (drawingTypes.has(node.type) || inlineBlocks.has(node.type))) return [`<${node.type}> draws only on a page: put it in a <Page>`]
  if (place.text && drawingTypes.has(node.type) && node.type !== 'Text') return [`<${node.type}> cannot sit in a <Text>, which holds text, field components and <Text>s`]
  if (!place.text && inlineBlocks.has(node.type)) return [`<${node.type}> writes text, so it sits in a <Text>`]
  return []
}

/** Problems of a document's tree without the models, each with where it is. */
export const documentProblems = (tree: LayoutNode): string[] => {
  if (tree.custom || tree.type !== 'Document') return [`the root element is <${tree.type}>, it must be <Document>`]
  const resource = typeof tree.props.resource === 'string' ? tree.props.resource : ''
  // The records around each element, as the layout blocks' own checks need them
  const scopes = new Map<LayoutNode, Parameters<typeof blockProblems>[1]>()
  walkTree(tree, (node, { scope }) => void scopes.set(node, scope), { path: '<Document>', scope: { stack: [], root: resource } })
  const problems: string[] = []

  const visit = (node: LayoutNode, place: Place) => {
    const report = (problem: string) => problems.push(`${place.path}: ${problem}`)
    if (node.custom) return report(`<${node.type}> is no built-in block, such as a frame element, which a document cannot draw`)
    const own = node === tree || drawingTypes.has(node.type)
    if (!own && !layoutBlocks.has(node.type)) return report(`<${node.type}> does not draw in a document, which takes ${[...drawingTypes, ...layoutBlocks].join(', ')}`)
    if (node !== tree) placeProblems(node, place).forEach(report)
    if (own) drawingProblems(node).forEach(report)
    // A document draws no links, so a reference may sit in another
    else blockProblems(node, scopes.get(node)!, { links: false }).forEach(report)
    const sheet = node.type === 'Page' || node === tree ? sheetOf(node) : undefined
    const sheets = sheet ? [sheet, ...place.sheets] : place.sheets
    styleProblems(node, sheets).forEach(report)
    const inner: Place = { ...place, sheets, page: place.page || node.type === 'Page', text: place.text || node.type === 'Text' || node.type === 'Watermark' }
    const visitInner = (child: LayoutChild, path: (child: LayoutNode) => string, noMatch: boolean) => {
      if (typeof child !== 'string') return visit(child, { ...inner, noMatch, path: path(child) })
      if (!inner.text && child.trim() !== '') report(`holds the text "${child.trim()}", which sits in a <Text>`)
    }
    // The layout blocks' own check refuses a `Match` among their children
    node.children.forEach((child) => visitInner(child, (element) => childPath(place.path, element), own))
    fallbackOf(node).forEach((child) => visitInner(child, (element) => `${place.path} fallback={<${element.type}>}`, true))
  }

  visit(tree, { path: '<Document>', page: false, text: false, noMatch: false, sheets: [] })
  // The server draws it, where no page's state is
  return [...problems, ...browserStateProblems(tree).map((problem) => `<Document>: ${problem}`)]
}
