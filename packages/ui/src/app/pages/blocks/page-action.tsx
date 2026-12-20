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

// Loaded with its first dialog, as a record's actions load it
const FlowDialog = lazy(() => import('../../dialogs/flow-dialog').then((module) => ({ default: module.FlowDialog })))

type PageActionProps = { action: ActionModel; label?: string; variant?: ButtonVariant; className?: string }

// The item around the button, such as a row of a function's answer, which the action's slots and `when` read
const useItem = () => {
  const stack = useScopeStack()
  const top = stack.at(-1)
  return { stack, item: top && 'item' in top && typeof top.item === 'object' && top.item !== null ? (top.item as Record<string, unknown>) : undefined }
}

const PageFlow = ({ action, label, variant, className }: PageActionProps) => {
  const { stack } = useItem()
  const flow = useShellFlow(action, valueScopeOf(stack))
  return (
    <>
      <Button size="sm" variant={variant ?? action.variant ?? 'secondary'} className={className} loading={flow.running} onClick={() => void flow.run()}>
        {label ?? action.label}
      </Button>
      {flow.dialog && (
        <Suspense>
          <FlowDialog action={action} label={label ?? action.label} scope={undefined} led={flow.dialog} onCancel={flow.close} onCalls={flow.submit} onDone={flow.close} />
        </Suspense>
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
  const { action, label, variant, className } = props
  const { stack, item } = useItem()
  const app = useAppAddress()
  const [holds] = useStackConditions(action.when === undefined ? [] : [action.when], stack)
  if (action.when !== undefined && holds !== true) return null
  const run = action.run
  if (run?.kind === 'link') {
    return (
      <RouteLink to={actionLink(run, item, app)} className={cn(buttonClass({ size: 'sm', variant: variant ?? action.variant ?? 'secondary' }), className)}>
        {label ?? action.label}
      </RouteLink>
    )
  }
  return <PageFlow {...props} />
}
