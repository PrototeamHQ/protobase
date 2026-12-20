import type { LinkProps } from '@protobase/layout'
import { appPath } from '@protobase/schema'
import { safeFieldUrl, scopeLookup } from '@protobase/layout'
import { useContext } from 'react'
import { MetaContext } from '../../../data/meta-context'
import { fillAddressFrom } from '@protobase/schema/internal'
import { AppLink } from '../../use-app-address'
import { useContentSource } from '../in-resource'
import { usePageParamValues } from '../page-params'
import { useScopeStack, valueScopeOf } from '../record-scope'
import { cn } from '../../../lib/cn'
import { buttonClass } from '../../../primitives/button'
import { propsOf, type BlockProps } from './block-props'
import { menuItemClass } from '../../../primitives/menu-item'
import { inMenu, useMenuItems } from './menu-items'
import { leadsOutOfSource } from './out-of-source'
import { OutOfSourceLink } from './out-of-source-link'

const linkStyle = 'font-medium text-primary-text hover:underline'

/**
 * `to` an address in the app, through the router, its `{{path}}`s filled from the records around it and the page's
 * parameters; an `href` (`mailto:`, `https:`) is an ordinary anchor. It shows its children, text and spans inline, else where it leads.
 * In a source's content, an address that leads out of the source draws the same link, which says what is not available
 * from the source instead of opening the app's resource or page of that name, which is another (see `leadsOutOfSource`).
 */
export const LinkBlock = (block: BlockProps) => {
  const menu = useMenuItems()
  // In a menu, an item of its list, with the look of the menu's items
  if (menu) return inMenu(menu, <LinkOf {...block} className={menuItemClass} role="menuitem" />)
  return <LinkOf {...block} />
}

const LinkOf = ({ node, children, className, role }: BlockProps & { role?: 'menuitem' }) => {
  const props = propsOf<LinkProps>(node)
  const source = useContentSource()
  const schemes = useContext(MetaContext)?.linkSchemes
  const scope = { ...valueScopeOf(useScopeStack()), params: usePageParamValues() }
  // A button's look, to which classes add; otherwise classes of its own replace the link's look
  const style = props.variant && !role ? cn(buttonClass({ variant: props.variant }), className) : (className ?? linkStyle)
  // Children that are only blank text show nothing, so the link shows where it leads instead
  const content = node.children.some((child) => typeof child !== 'string' || child.trim() !== '') ? children : undefined
  if (props.to) {
    const to = fillAddressFrom(props.to, scopeLookup(scope))
    if (leadsOutOfSource(source, to))
      return (
        <OutOfSourceLink className={style} role={role} title={props.title}>
          {content ?? appPath(to)}
        </OutOfSourceLink>
      )
    return <AppLink to={to} className={style} role={role} title={props.title}>{content ?? appPath(to)}</AppLink>
  }
  // A path on the app's origin is a page the server serves outside the app, loaded in full in this tab; a web address
  // opens in a new one. One a record filled with a scheme that could run code, or that the app does not declare, shows as text.
  const href = safeFieldUrl(props.href ?? '', schemes)
  if (href === undefined) return <span className={className} title={props.title}>{content ?? props.href}</span>
  return <a href={href} className={style} role={role} title={props.title} {...(/^https?:/i.test(href) && { target: '_blank', rel: 'noreferrer' })}>{content ?? href}</a>
}
