import { secretInputNames } from './form-inputs'
import { isLayoutNode, type LayoutNode } from './node'
import { walkTree } from './walk'

// A secret input's value goes only to what sends it: a dialog's button's calls, a `FunctionCall`'s body and a page
// form's body. Nothing else may read it, so it never shows or goes anywhere else.

// The text of every prop of the tree but a secret input's own and the bodies that send it, where a `@form.<name>` would show or send its value
const propTexts = (node: LayoutNode, root: LayoutNode): string[] => {
  if (!node.custom && node.type === 'Input' && node.props.type === 'secret') return []
  const sends = !node.custom && (node.type === 'FunctionCall' || (node.type === 'Form' && node === root))
  const texts: string[] = []
  const collect = (value: unknown): void => {
    if (typeof value === 'string') texts.push(value)
    else if (isLayoutNode(value)) texts.push(...propTexts(value, root))
    else if (Array.isArray(value)) value.forEach(collect)
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(collect)
  }
  for (const [prop, value] of Object.entries(node.props)) if (!(sends && prop === 'body')) collect(value)
  for (const child of node.children) texts.push(...(typeof child === 'string' ? [child] : propTexts(child, root)))
  return texts
}

/**
 * What is wrong with the secret inputs of a dialog or a page's form, `tree`: one with a default, or whose value
 * anything reads but what sends it, `sender` naming what may, which would show it or send it elsewhere.
 */
export const secretReadProblems = (tree: LayoutNode, sender: string) => {
  const names = secretInputNames(tree)
  if (names.length === 0) return []
  const texts = propTexts(tree, tree)
  const defaults: string[] = []
  walkTree(tree, (node) => {
    if (!node.custom && node.type === 'Input' && node.props.type === 'secret' && node.props.defaultValue !== undefined) defaults.push(String(node.props.name))
  })
  return [
    ...defaults.map((name) => `the secret input "${name}" takes no defaultValue`),
    ...names.filter((name) => texts.some((text) => new RegExp(`@form\\.${name}(?![A-Za-z0-9_])`).test(text))).map((name) => `@form.${name} reads the secret input "${name}", whose value only ${sender} get`),
  ]
}
