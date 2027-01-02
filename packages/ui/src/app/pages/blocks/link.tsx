import type { LinkProps } from '@protobase/layout'
import { appPath, type AppAddress } from '@protobase/schema'
import { safeFieldUrl, scopeLookup, type ValueScope } from '@protobase/layout'
import { useContext, useRef, useState, type AnchorHTMLAttributes, type MouseEvent, type ReactElement } from 'react'
import { MetaContext } from '../../../data/meta-context'
import { fillAddressFrom, fillText, flowBody, hrefField, valueText } from '@protobase/schema/internal'
import { useClient } from '../../../data/api-provider'
import { answeredUrl } from './link-via'
import { useFormScope } from '../../dialogs/flow-form'
import { AppLink, useAppAddress } from '../../use-app-address'
import { useContentSource } from '../in-resource'
import { usePageParamValues } from '../page-params'
import { useScopeStack, valueScopeOf } from '../record-scope'
import { cn } from '../../../lib/cn'
import { buttonClass } from '../../../primitives/button'
import { propsOf, type BlockProps } from './block-props'
import { menuItemClass } from '../../../primitives/menu-item'
import { ItemLogo } from '../../../primitives/item-logo'
import { inMenu, useMenuItems } from './menu-items'
import { leadsOutOfSource } from './out-of-source'
import { OutOfSourceLink } from './out-of-source-link'

const linkStyle = 'font-medium text-primary-text hover:underline'

/**
 * An href with its `{{path}}`s filled from the records around the link, a dialog's answers and the shell's reads: a lone
 * `{{path}}` is the URL that value holds, as it is; any other's values are percent-encoded into it. A missing value is empty.
 */
export const filledHref = (href: string, lookup: (path: string) => unknown) => {
  if (!href.includes('{{')) return href
  const whole = hrefField(href)
  if (whole !== undefined) return valueText(lookup(whole))
  return fillText(href, (path) => encodeURIComponent(valueText(lookup(path))))
}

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

// A plain press of the link, which its call goes before; one that opens a new tab or a menu only follows it
const plainPress = (event: MouseEvent<HTMLElement>) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

/** A link with a call on the side: pressed, it posts the call, then goes where it answers, or where the link leads. */
const ViaLink = ({ via, scope, children }: { via: NonNullable<LinkProps['via']>; scope: ValueScope; children: ReactElement }) => {
  const client = useClient()
  const [going, setGoing] = useState(false)
  // The press that follows the link itself, once its call went, which the call lets through
  const following = useRef(false)
  const press = (event: MouseEvent<HTMLElement>) => {
    const anchor = (event.target as HTMLElement).closest('a')
    if (!anchor || !plainPress(event) || following.current) return
    event.preventDefault()
    if (going) return
    setGoing(true)
    // Where the link leads by itself, as it would go: through the router, in this tab
    const own = () => {
      following.current = true
      anchor.removeAttribute('target')
      anchor.click()
      following.current = false
    }
    void client
      .invoke<unknown>(via.function, { method: 'POST', body: flowBody(via.body ?? {}, scopeLookup(scope)) })
      .then(
        (answer) => {
          const url = answeredUrl(answer)
          return url === undefined ? own() : window.location.assign(url)
        },
        () => own(),
      )
      .finally(() => setGoing(false))
  }
  return (
    <span className="contents" onClickCapture={press} aria-busy={going || undefined}>
      {children}
    </span>
  )
}

const LinkOf = (block: BlockProps & { role?: 'menuitem' }) => {
  const props = propsOf<LinkProps>(block.node)
  const scope = { ...valueScopeOf(useScopeStack()), params: usePageParamValues(), ...useFormScope() }
  const link = <PlainLink {...block} />
  return props.via ? <ViaLink via={props.via} scope={scope}>{link}</ViaLink> : link
}

const PlainLink = ({ node, children, className, role }: BlockProps & { role?: 'menuitem' }) => {
  const props = propsOf<LinkProps>(node)
  const source = useContentSource()
  const schemes = useContext(MetaContext)?.linkSchemes
  const scope = { ...valueScopeOf(useScopeStack()), params: usePageParamValues(), ...useFormScope() }
  // A button's look, to which classes add; otherwise classes of its own replace the link's look
  // A logo stands before what it shows, beside it in one line
  const style = cn(props.variant && !role ? cn(buttonClass({ variant: props.variant }), className) : (className ?? linkStyle), props.logo !== undefined && !role && 'inline-flex items-center gap-1.5')
  const logo = <ItemLogo src={props.logo} tint={props.logoTint} alone={props.logoAlone === true} />
  // Children that are only blank text show nothing, so the link shows where it leads instead; beside a logo alone they
  // name the link for screen readers only
  const shown = node.children.some((child) => typeof child !== 'string' || child.trim() !== '') ? children : undefined
  const content = shown !== undefined && props.logoAlone === true && props.logo !== undefined ? <span className="sr-only">{shown}</span> : shown
  if (props.to) {
    const to = fillAddressFrom(props.to, scopeLookup(scope))
    if (leadsOutOfSource(source, to))
      return (
        <OutOfSourceLink className={style} role={role} title={props.title}>
          {logo}
          {content ?? appPath(to)}
        </OutOfSourceLink>
      )
    if (props.reload === true) return <FullLoadLink to={to} className={style} role={role} title={props.title}>{logo}{content ?? appPath(to)}</FullLoadLink>
    return <AppLink to={to} className={style} role={role} title={props.title}>{logo}{content ?? appPath(to)}</AppLink>
  }
  // A path on the app's origin is a page the server serves outside the app, loaded in full in this tab; a web address
  // opens in a new one. One a record filled with a scheme that could run code, or that the app does not declare, shows as text.
  const filled = filledHref(props.href ?? '', scopeLookup(scope))
  const href = safeFieldUrl(filled, schemes)
  if (href === undefined) return <span className={className} title={props.title}>{content ?? filled}</span>
  // A web address opens in a new tab, unless the app says it goes in this one, and a path in this one unless it says otherwise
  const newTab = props.newTab === true || (/^https?:/i.test(href) && props.sameTab !== true)
  return <a href={href} className={style} role={role} title={props.title} {...(newTab && { target: '_blank', rel: 'noreferrer' })}>{logo}{content ?? href}</a>
}

// A link to a page of the app that the browser loads in full, as a new visit, since the router does not follow it
const FullLoadLink = ({ to, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: AppAddress }) => {
  const { href } = useAppAddress()
  return (
    <a href={href(to)} data-full-load="" {...rest}>
      {children}
    </a>
  )
}
