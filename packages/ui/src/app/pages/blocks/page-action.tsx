import { runningProps, useActionLook } from '../action-look'
import { lazy, Suspense } from 'react'
import type { ButtonVariant } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { Button, buttonClass } from '../../../primitives/button'
import { RouteLink } from '../../../primitives/route-link'
import { cn } from '../../../lib/cn'
import { useShellFlow } from '../../shell-slots/use-shell-action'
import { useAppAddress } from '../../use-app-address'
import { actionLink } from '../action-link'
import { useScopeStack, valueScopeOf } from '../record-scope'
import { useStackConditions } from '../use-conditions'
import { ItemLogo } from '../../../primitives/item-logo'
import { menuItemClass } from '../../../primitives/menu-item'
import { inMenu, MenuItemsProvider, useMenuItems } from './menu-items'

// Loaded with its first dialog, as a record's actions load it
const FlowDialog = lazy(() => import('../../dialogs/flow-dialog').then((module) => ({ default: module.FlowDialog })))

type PageActionProps = { action: ActionModel; label?: string; variant?: ButtonVariant; logo?: string; logoTint?: 'text'; className?: string }

// The item around the button, such as a row of a function's answer, which the action's slots and `when` read; on a
// record page's blocks with no item around it, the record
const useItem = () => {
  const stack = useScopeStack()
  const top = stack.at(-1)
  if (top && 'item' in top) return { stack, item: typeof top.item === 'object' && top.item !== null ? (top.item as Record<string, unknown>) : undefined }
  return { stack, item: top && 'record' in top ? top.record : undefined }
}

const PageFlow = ({ action, label, variant, logo, logoTint, className }: PageActionProps) => {
  const { stack } = useItem()
  const menu = useMenuItems()
  const flow = useShellFlow(action, valueScopeOf(stack))
  const look = useActionLook()
  const shown = label ?? action.label
  return (
    <>
      {menu ? (
        // In a menu, an item of its list; the flow stays here, so its dialog stays open after the menu closes
        inMenu(
          menu,
          <button type="button" role="menuitem" className={menuItemClass} disabled={flow.running} onClick={() => void flow.run()}>
            <ItemLogo src={logo} tint={logoTint} />
            <span className="block font-medium">{shown}</span>
          </button>,
        )
      ) : (
        <Button size={look.size} variant={variant ?? action.variant ?? 'secondary'} className={className} {...runningProps(look, flow.running)} onClick={() => void flow.run()}>
          <ItemLogo src={logo} tint={logoTint} />
          {shown}
        </Button>
      )}
      {flow.dialog && (
        // What its dialog holds is no item of the menu it opened from
        <MenuItemsProvider value={undefined}>
          <Suspense>
            <FlowDialog action={action} label={shown} scope={undefined} led={flow.dialog} onCancel={flow.close} onCalls={flow.submit} onDone={flow.close} />
          </Suspense>
        </MenuItemsProvider>
      )}
    </>
  )
}

/**
 * A page's own action where an `<Action name>` on no record places it: a link, a real one, or a flow, which runs on the
 * item around it, its `{{id}}` that item's, and opens its dialogs on no record. Its `when`, which may read the item, is
 * decided here; one that fails leaves it out.
 */
export const PageActionButton = (props: PageActionProps) => {
  const { action, label, variant, logo, logoTint, className } = props
  const { stack, item } = useItem()
  const app = useAppAddress()
  const menu = useMenuItems()
  const look = useActionLook()
  const [holds] = useStackConditions(action.when === undefined ? [] : [action.when], stack)
  if (action.when !== undefined && holds !== true) return null
  const run = action.run
  if (run?.kind === 'link') {
    const to = actionLink(run, item, app, action.reload === true)
    if (menu) return inMenu(menu, <RouteLink to={to} role="menuitem" className={menuItemClass}><ItemLogo src={logo} tint={logoTint} /><span className="block font-medium">{label ?? action.label}</span></RouteLink>)
    return (
      <RouteLink to={to} className={cn(buttonClass({ size: look.size, variant: variant ?? action.variant ?? 'secondary' }), className)}>
        <ItemLogo src={logo} tint={logoTint} />
        {label ?? action.label}
      </RouteLink>
    )
  }
  return <PageFlow {...props} />
}
