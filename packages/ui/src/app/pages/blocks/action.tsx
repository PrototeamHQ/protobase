import { useLayoutList } from '../layout-list'
import { propsOf, type BlockProps } from './block-props'
import { ActionButton } from './action-button'
import { ListActionButton } from './list-action'
import { PageActionButton } from './page-action'
import { usePageAction } from '../page-actions'
import { useState } from 'react'
import type { ActionProps } from '@protobase/layout'
import { reportError } from '../../error-reporting'
import { ActionFailureProvider } from '../action-failure'
import { text } from '../messages'

/**
 * An Action block: its button, on the record around it, or, directly in a list of records and naming no other resource,
 * on each record of that list.
 */
export const ActionBlock = (block: BlockProps) => {
  const { failure, report } = propsOf<ActionProps>(block.node)
  const [failed, setFailed] = useState<unknown>()
  // Each Action answers for its own button alone, so an Action in a dialog it opens takes nothing of this one's
  const take = failure === undefined && report !== true ? undefined : (error: unknown) => {
    if (report === true) reportError(error)
    if (failure !== 'below') return false
    setFailed(error)
    return true
  }
  const shown = <ActionFailureProvider value={take}><OneAction {...block} /></ActionFailureProvider>
  if (failure !== 'below') return shown
  return (
    // A new press clears the last failure, which shows again if this run fails too
    <span className="inline-flex flex-col items-start gap-1" onClickCapture={() => setFailed(undefined)}>
      {shown}
      {failed !== undefined && (
        <span role="alert" className="text-xs text-danger-text">
          {failed instanceof Error ? failed.message : text('somethingWrong')}
        </span>
      )}
    </span>
  )
}

const OneAction = ({ node, className }: BlockProps) => {
  const props = propsOf<ActionProps>(node)
  const list = useLayoutList()
  const own = usePageAction(props.name)
  const model = list?.model
  if (model && (props.resource === undefined || props.resource === model.name)) return <ListActionButton {...props} model={model} items={list.items} className={className} />
  // An action of the page itself, or of a record page's block tree, on the item around it if any, else on the record
  if (own && props.resource === undefined) return <PageActionButton action={own} {...(props.label !== undefined && { label: props.label })} {...(props.variant !== undefined && { variant: props.variant })} {...(props.logo !== undefined && { logo: props.logo })} {...(className !== undefined && { className })} />
  return <ActionButton {...props} className={className} />
}
