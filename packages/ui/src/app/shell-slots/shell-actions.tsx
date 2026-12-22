import { lazy, Suspense } from 'react'
import type { ActionModel } from '@protobase/schema'
import { Button, buttonClass } from '../../primitives/button'
import { RouteLink } from '../../primitives/route-link'
import { actionLink } from '../pages/action-link'
import { useStackConditions } from '../pages/use-conditions'
import { useAppAddress } from '../use-app-address'
import { useShellFlow } from './use-shell-action'

// Loaded with its first dialog, as a record's actions load it
const FlowDialog = lazy(() => import('../dialogs/flow-dialog').then((module) => ({ default: module.FlowDialog })))

type LinkAction = ActionModel & { run: Extract<ActionModel['run'], { kind: 'link' }> }

// A link is a link, looking as the flows' buttons do, so the browser shows where it goes and can open it in a new tab
const ShellLink = ({ action }: { action: LinkAction }) => {
  const app = useAppAddress()
  return (
    <RouteLink to={actionLink(action.run, undefined, app, action.reload === true)} className={buttonClass({ size: 'sm', variant: action.variant ?? 'secondary' })}>
      {action.label}
    </RouteLink>
  )
}

/** A flow of the shell's on its own button, labelled `label`, such as a notice's link names it, else as the action is. */
export const ShellFlow = ({ action, label = action.label }: { action: ActionModel; label?: string }) => {
  const flow = useShellFlow(action)
  return (
    <>
      <Button size="sm" variant={action.variant ?? 'secondary'} loading={flow.running} onClick={() => void flow.run()}>
        {label}
      </Button>
      {/* Its dialogs open on no record: they read their own inputs and reads, and what the calls before them answered */}
      {flow.dialog && (
        <Suspense>
          <FlowDialog action={action} label={action.label} scope={undefined} led={flow.dialog} onCancel={flow.close} onCalls={flow.submit} onDone={flow.close} />
        </Suspense>
      )}
    </>
  )
}

/**
 * The app's own actions in the top bar, as `/meta` gives them to the user: links, and flows that run on no record. An
 * action `/meta` left its `when` on reads the shell's function reads, so it shows once that holds for what they answered.
 */
export const ShellActions = ({ actions }: { actions: readonly ActionModel[] }) => {
  const decided = actions.flatMap((action) => (action.when === undefined ? [] : [action.when]))
  const holds = useStackConditions(decided, [])
  const shown = actions.filter((action) => action.when === undefined || holds[decided.indexOf(action.when)] === true)
  return shown.map((action) => (action.run?.kind === 'link' ? <ShellLink key={action.name} action={action as LinkAction} /> : <ShellFlow key={action.name} action={action} />))
}
