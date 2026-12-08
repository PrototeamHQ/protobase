import type { LinkProps } from '@protobase/layout'
import { appPath } from '@protobase/schema'
import { scopeLookup } from '@protobase/layout'
import { fillAddressFrom } from '@protobase/schema/internal'
import { AppLink } from '../../use-app-address'
import { useContentSource } from '../in-resource'
import { text } from '../messages'
import { usePageParamValues } from '../page-params'
import { useScopeStack, valueScopeOf } from '../record-scope'
import { cn } from '../../../lib/cn'
import { buttonClass } from '../../../primitives/button'
import { propsOf, type BlockProps } from './block-props'
import { outOfSource } from './out-of-source'

const linkStyle = 'font-medium text-primary-text hover:underline'

/**
 * `to` an address in the app, through the router, its `{{path}}`s filled from the records around it and the page's
 * parameters; an `href` (`mailto:`, `https:`) is an ordinary anchor. It shows its children, text and spans inline, else where it leads.
 * In a source's content, an address that leads out of the source says what is not available from it instead, since
 * the app's resource or page of that name is another (see `outOfSource`).
 */
export const LinkBlock = ({ node, children, className }: BlockProps) => {
  const props = propsOf<LinkProps>(node)
  const source = useContentSource()
  const scope = { ...valueScopeOf(useScopeStack()), params: usePageParamValues() }
  // A button's look, to which classes add; otherwise classes of its own replace the link's look
  const style = props.variant ? cn(buttonClass({ variant: props.variant }), className) : (className ?? linkStyle)
  // Children that are only blank text show nothing, so the link shows where it leads instead
  const content = node.children.some((child) => typeof child !== 'string' || child.trim() !== '') ? children : undefined
  if (props.to) {
    const to = fillAddressFrom(props.to, scopeLookup(scope))
    const missing = outOfSource(source, to)
    if (source && missing !== undefined) return <span className="text-muted-foreground">{text('notFromSource', { name: missing, source: source.label })}</span>
    return <AppLink to={to} className={style}>{content ?? appPath(to)}</AppLink>
  }
  const href = props.href ?? ''
  return <a href={href} className={style} {...(href.startsWith('http') && { target: '_blank', rel: 'noreferrer' })}>{content ?? href}</a>
}
