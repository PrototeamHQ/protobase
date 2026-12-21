import { menuItemTypes } from './menu'
import type { LayoutNode } from './node'
import { paramNamePattern } from './page-params'
import { actsOnList, type Scope } from './walk'

// The props of the blocks that copy text, open a menu or show a banner, which their specs cannot say alone.

/** A copy button copies a field or a text, never both. */
export const copyButtonProblems = ({ props }: LayoutNode): string[] =>
  (props.source === undefined) === (props.value === undefined) ? ['takes exactly one of "source" (a field of the record around it) and "value" (a text)'] : []

/** A menu holds `Link`s, `Action`s and the `MenuDivider`s that part them only, each action on one record, since a menu item runs it on one. */
export const menuProblems = (node: LayoutNode, scope: Scope): string[] =>
  node.children.flatMap((child) => {
    if (typeof child === 'string') return child.trim() === '' ? [] : ['holds <Link>s, <Action>s and <MenuDivider>s only, not text; give the text a <Link>']
    if (child.custom || !menuItemTypes.has(child.type)) return [`holds <Link>s, <Action>s and <MenuDivider>s only, not a <${child.type}>`]
    return actsOnList(child, scope) ? [`holds <Action name="${child.props.name}">, which would run on each record of the list around it; a menu's action runs on one record, so name its "resource" or put the menu inside a record`] : []
  })

/** An address notice names the query parameter it shows for; its value needs that name. */
export const bannerProblems = ({ props }: LayoutNode): string[] => {
  if (props.param === undefined) return props.value !== undefined ? ['"value" is the value of "param", which it needs'] : []
  return paramNamePattern.test(String(props.param)) ? [] : [`"param" must be a query parameter's name, such as "checkout": ${paramNamePattern}`]
}
