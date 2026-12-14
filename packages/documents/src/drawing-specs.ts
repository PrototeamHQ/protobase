import { isLayoutNode, type LayoutNode, type LayoutValue } from '@protobase/layout'

// What each block a document draws takes, checked as the config loads, for trees written without TypeScript.

type Check = [test: (value: LayoutValue) => boolean, expected: string]

const isObject = (value: LayoutValue): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value) && !isLayoutNode(value)

const text: Check = [(value) => typeof value === 'string', 'text']
const flag: Check = [(value) => typeof value === 'boolean', 'true or false']
const styleNames: Check = [(value) => typeof value === 'string' && value.trim() !== '', 'the names of styles, such as "heading total"']
const isStyle = (value: LayoutValue) => isObject(value) && Object.values(value).every((item) => typeof item === 'string' || typeof item === 'number')
const sheet: Check = [(value) => isObject(value) && Object.values(value).every(isStyle), "styles by name, each React PDF's style properties, such as { heading: { fontSize: 14 } }"]
const isFont = (value: LayoutValue) =>
  isObject(value) && typeof value.family === 'string' && typeof value.src === 'string' && (value.src.startsWith('/') || value.src.startsWith('https://')) &&
  (value.fontWeight === undefined || typeof value.fontWeight === 'number' || value.fontWeight === 'normal' || value.fontWeight === 'bold') && (value.fontStyle === undefined || value.fontStyle === 'normal' || value.fontStyle === 'italic') &&
  Object.keys(value).every((key) => ['family', 'src', 'fontWeight', 'fontStyle'].includes(key))
const fonts: Check = [(value) => Array.isArray(value) && value.every(isFont), "a list of fonts, each { family, src } with src an absolute path on the server or an https: URL, and, if it likes, fontWeight a number, normal or bold, and fontStyle normal or italic"]
const orientation: Check = [(value) => value === 'portrait' || value === 'landscape', 'portrait or landscape']
const pageFormat: Check = [(value) => typeof value === 'string' && value.includes('{page}'), 'text with {page}, and {pages} if it likes, such as "{page} / {pages}"']

type Spec = { props: Record<string, Check>; required?: string[]; children: boolean }

const box: Spec = { props: { style: styleNames, wrap: flag, fixed: flag }, children: true }

const specs: Record<string, Spec> = {
  Document: { props: { resource: text, title: text, author: text, subject: text, filename: text, stored: text, language: text, styles: sheet, fonts }, required: ['resource'], children: true },
  Page: { props: { size: text, orientation, style: styleNames, styles: sheet, wrap: flag }, children: true },
  Box: box,
  Row: box,
  Column: box,
  Text: box,
  Watermark: { props: { style: styleNames, textStyle: styleNames }, children: true },
  PageNumber: { props: { format: pageFormat, style: styleNames, fixed: flag }, required: ['format'], children: false },
}

/** The blocks a document draws, each one React PDF element. */
export const drawingTypes: ReadonlySet<string> = new Set(Object.keys(specs).filter((type) => type !== 'Document'))

/** The style sheet a `Document` or `Page` holds, when it holds one. */
export const sheetOf = (node: LayoutNode) => (isObject(node.props.styles ?? null) ? (node.props.styles as Record<string, LayoutValue>) : undefined)

/** Problems of a drawing block's props and children against what it takes. */
export const drawingProblems = ({ type, props, children }: LayoutNode): string[] => {
  const spec = specs[type]!
  const allowed = Object.keys(spec.props)
  return [
    ...Object.keys(props).filter((name) => !Object.hasOwn(spec.props, name)).map((name) => `unknown prop "${name}"; it takes ${allowed.join(', ')}`),
    ...(spec.required ?? []).filter((name) => !Object.hasOwn(props, name)).map((name) => `"${name}" is required`),
    ...Object.entries(props).flatMap(([name, value]) => {
      const check = spec.props[name]
      return check && !check[0](value) ? [`"${name}" must be ${check[1]}`] : []
    }),
    ...(!spec.children && children.length > 0 ? ['takes no children'] : []),
  ]
}
