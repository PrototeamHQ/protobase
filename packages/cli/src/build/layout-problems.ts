import { parseSync, Visitor, type ESTree } from 'vite'
import { positionAt } from './position-at'

const what = (value: ESTree.Expression | ESTree.JSXEmptyExpression, text: (node: ESTree.Node) => string): string | undefined => {
  if (value.type === 'ArrowFunctionExpression' || value.type === 'FunctionExpression') return 'a function'
  if (value.type === 'ClassExpression') return 'a class'
  if (value.type === 'NewExpression') return `a new ${text(value.callee)}`
  return
}

// The blocks whose children may be a function of the record each draws its children in
const recordChildBlocks = new Set(['RecordCard', 'CardRow', 'LinkedRecord', 'RecordRepeater'])

// The props that may be one arrow: a filter's or a condition's of the block's records, and a graph's `node`, of the
// record each node draws in
const conditionProps = new Set(['filter', 'edgeFilter', 'animated', 'dashed', 'dotted'])
const isArrowProp = (element: string, name: string) => conditionProps.has(name) || (name === 'node' && element === 'Graph')

// An arrow of one expression, `(f) => ...`, not a body of statements
const isExpressionArrow = (value: ESTree.Expression | ESTree.JSXEmptyExpression) => value.type === 'ArrowFunctionExpression' && value.body.type !== 'BlockStatement'

/** Every place in a layout file where JSX gets a value that cannot be static, and every hook call. */
export const layoutProblems = (code: string, file: string): string[] => {
  // Without the parentheses around an expression, which mean nothing here
  const { program } = parseSync(file, code, { lang: 'tsx', preserveParens: false })
  const problems: Array<{ start: number; text: string }> = []
  const text = (node: ESTree.Node) => code.slice(node.start, node.end)
  const add = (node: ESTree.Node, problem: string) => {
    const { line, column } = positionAt(code, node.start)
    problems.push({ start: node.start, text: `${file}:${line}:${column}: ${problem}` })
  }
  const checkChildren = (children: ESTree.JSXChild[], element: string) => {
    for (const child of children) {
      if (child.type !== 'JSXExpressionContainer') continue
      const kind = recordChildBlocks.has(element) && isExpressionArrow(child.expression) ? undefined : what(child.expression, text)
      if (kind) add(child, `a child of <${element}> is ${kind}; layout children must be elements or text, or for a ${[...recordChildBlocks].join(', ')} one arrow of its record.`)
    }
  }
  new Visitor({
    JSXElement: ({ openingElement, children }) => {
      const element = text(openingElement.name)
      for (const attribute of openingElement.attributes) {
        if (attribute.type !== 'JSXAttribute' || attribute.value?.type !== 'JSXExpressionContainer') continue
        const name = text(attribute.name)
        const kind = isArrowProp(element, name) && isExpressionArrow(attribute.value.expression) ? undefined : what(attribute.value.expression, text)
        if (kind) add(attribute, `<${element} ${name}> is ${kind}; layout props must be static data, a filter or condition may be one arrow of the builder, the node of a Graph one arrow of its record. Use <Action name="..."> for behaviour, a named tree() for a piece of your own, or a frame() element for a visual no block draws.`)
      }
      checkChildren(children, element)
    },
    JSXFragment: ({ children }) => checkChildren(children, ''),
    CallExpression: (call) => {
      const { callee } = call
      const name = callee.type === 'MemberExpression' && !callee.computed ? callee.property.name : text(callee)
      if (/^use[A-Z]/.test(name)) add(call, `${text(callee)}() is a hook; layouts have no state. Read state with @form, @action and @read in conditions and slots, or draw a visual of your own as a frame() element.`)
    },
  }).visit(program)
  return problems.sort((a, b) => a.start - b.start).map((problem) => problem.text)
}
