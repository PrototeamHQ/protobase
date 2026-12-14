import { Node, type ObjectLiteralExpression } from 'ts-morph'
import { parseSource } from '../scaffold/project'

// The object a config function returns: `({ env }) => ({ ... })`, or one with a body that returns it.
const returnedObject = (fn: Node) => {
  if (!Node.isArrowFunction(fn) && !Node.isFunctionExpression(fn)) return undefined
  const body = fn.getBody()
  const expression = Node.isParenthesizedExpression(body) ? body.getExpression() : Node.isBlock(body) ? body.getStatements().flatMap((statement) => (Node.isReturnStatement(statement) ? [statement.getExpression()] : [])).at(-1) : body
  const unwrapped = expression && Node.isParenthesizedExpression(expression) ? expression.getExpression() : expression
  return unwrapped && Node.isObjectLiteralExpression(unwrapped) ? unwrapped : undefined
}

/**
 * The config object `protobase.config.ts` exports by default: written out, passed to a call such as `defineConfig`,
 * or returned by the config function; `undefined` when it exports none the import can see.
 */
export const exportedConfigObject = (text: string) => {
  const source = parseSource(text, 'protobase.config.ts')
  const exported = source.getExportAssignment((assignment) => !assignment.isExportEquals())?.getExpression()
  const argument = Node.isCallExpression(exported) ? exported.getArguments()[0] : exported
  const object: ObjectLiteralExpression | undefined = argument && (Node.isObjectLiteralExpression(argument) ? argument : returnedObject(argument))
  return { source, object }
}

// The indentation of the line `node` starts on.
const indentOf = (text: string, node: Node) => {
  const lineStart = text.lastIndexOf('\n', node.getStart() - 1) + 1
  return /^[ \t]*/.exec(text.slice(lineStart))![0]
}

/** `entries` added to `object` after its last property: on lines of their own when it spans lines, otherwise inline. */
export const withEntries = (text: string, object: ObjectLiteralExpression, entries: string[]) => {
  const last = object.getProperties().at(-1)
  if (!last) return `${text.slice(0, object.getStart())}{ ${entries.join(', ')} }${text.slice(object.getEnd())}`
  const at = last.getEnd() + (text[last.getEnd()] === ',' ? 1 : 0)
  if (!object.getText().includes('\n')) return `${text.slice(0, last.getEnd())}, ${entries.join(', ')}${text.slice(last.getEnd())}`
  const indent = indentOf(text, last)
  const comma = at === last.getEnd() ? ',' : ''
  return `${text.slice(0, at)}${comma}${entries.map((entry) => `\n${indent}${entry},`).join('')}${text.slice(at)}`
}
