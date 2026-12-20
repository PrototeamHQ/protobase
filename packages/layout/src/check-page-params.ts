import { declaredParams } from './declared-params'
import type { LayoutNode } from './node'
import { paramNamePattern, type Choice } from './page-params'
import { selectBlocks, selectOf, selectResourceProp } from './select-blocks'
import { label, walkTree } from './walk'

// Where a page's parameters are declared, checked without the models: each name once, as a plain name, and a
// `SelectInput`'s choices and default one value each.

const nameProblem = (prop: string, name: string) => (paramNamePattern.test(name) ? [] : [`"${prop}" names a page parameter, such as window, and "${name}" is none`])

const inputProblems = ({ props }: LayoutNode): string[] => {
  const problems = nameProblem('source', String(props.source))
  const choices = props.choices as Choice[] | undefined
  if (!choices) return props.defaultValue === undefined ? problems : [...problems, '"defaultValue" is one of the choices; give it "choices"']
  const ids = choices.map((choice) => String(choice.id))
  const twice = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))]
  problems.push(...twice.map((id) => `"choices" holds the id "${id}" twice`))
  // An empty id is no value the address can hold, so the choice could never be told apart from none
  if (ids.includes('')) problems.push('"choices" holds an empty id; give each choice an id the address can hold')
  if (choices.length === 0) problems.push('"choices" holds no choice')
  if (props.defaultValue !== undefined && !ids.includes(String(props.defaultValue))) problems.push(`"defaultValue" "${props.defaultValue}" is none of the choices' ids: ${ids.join(', ')}`)
  return problems
}

const selectProblems = ({ type, props, children }: LayoutNode): string[] => {
  const among = selectResourceProp(type)
  if (typeof props.select === 'string') return [...nameProblem('select', props.select), ...(props[among] === undefined ? [`"select" needs "${among}", the records it chooses from`] : [])]
  return children.length > 0 ? ['takes children only with "select": they draw the row it chooses'] : []
}

/** Problems of a page's parameters: names a page sets twice or that are no names, choices, defaults and `select`s. */
export const pageParamProblems = (tree: LayoutNode): string[] => {
  const problems: string[] = []
  // What the page reads from its address without drawing it is a name of the address too, which nothing on it sets
  const read = declaredParams(tree)
  for (const name of read) nameProblem('params', name).forEach((problem) => problems.push(`${label(tree)}: ${problem}`))
  for (const name of new Set(read.filter((name, index) => read.indexOf(name) !== index))) problems.push(`${label(tree)}: params names "${name}" twice`)
  const seen = new Set<string>(read)
  walkTree(tree, (node, { path }) => {
    const report = (problem: string) => problems.push(`${path}: ${problem}`)
    const builtIn = !node.custom
    const declared = builtIn && node.type === 'SelectInput' ? node.props.source : selectOf(node)?.param
    if (builtIn && node.type === 'SelectInput') inputProblems(node).forEach(report)
    if (builtIn && selectBlocks.has(node.type)) selectProblems(node).forEach(report)
    // A custom component's `select` is a name of the address as a built-in block's is
    if (!builtIn && typeof declared === 'string') nameProblem('select', declared).forEach(report)
    if (typeof declared !== 'string') return
    if (read.includes(declared)) report(`the page parameter "${declared}" is one the Page reads from its address without drawing it; a SelectInput or select that sets it would draw it`)
    else if (seen.has(declared)) report(`the page parameter "${declared}" is set twice on the page; give each SelectInput and select a name of its own`)
    seen.add(declared)
  })
  return problems
}
