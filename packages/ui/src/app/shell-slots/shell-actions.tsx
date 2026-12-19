import type { ActionModel } from '@protobase/schema'
import { Button, buttonClass } from '../../primitives/button'
import { RouteLink } from '../../primitives/route-link'
import { actionLink } from '../pages/action-link'
import { useAppAddress } from '../use-app-address'
import { useShellFlow } from './use-shell-action'

type LinkAction = ActionModel & { run: Extract<ActionModel['run'], { kind: 'link' }> }

// A link is a link, looking as the flows' buttons do, so the browser shows where it goes and can open it in a new tab
const ShellLink = ({ action }: { action: LinkAction }) => {
  const app = useAppAddress()
  return (
    <RouteLink to={actionLink(action.run, undefined, app)} className={buttonClass({ size: 'sm', variant: action.variant ?? 'secondary' })}>
      {action.label}
    </RouteLink>
  )
}

const ShellFlow = ({ action }: { action: ActionModel }) => {
  const flow = useShellFlow(action)
  return (
    <Button size="sm" variant={action.variant ?? 'secondary'} loading={flow.running} onClick={() => void flow.run()}>
      {action.label}
    </Button>
  )
}

/** The app's own actions in the top bar, as `/meta` gives them to the user: links, and flows that run on no record. */
export const ShellActions = ({ actions }: { actions: readonly ActionModel[] }) =>
  actions.map((action) => (action.run?.kind === 'link' ? <ShellLink key={action.name} action={action as LinkAction} /> : <ShellFlow key={action.name} action={action} />))
