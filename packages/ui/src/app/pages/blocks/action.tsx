import { useLayoutList } from '../layout-list'
import { propsOf, type BlockProps } from './block-props'
import { ActionButton } from './action-button'
import { ListActionButton } from './list-action'
import { PageActionButton } from './page-action'
import { usePageAction } from '../page-actions'
import type { ActionProps } from '@protobase/layout'

/**
 * An Action block: its button, on the record around it, or, directly in a list of records and naming no other resource,
 * on each record of that list.
 */
export const ActionBlock = ({ node, className }: BlockProps) => {
  const props = propsOf<ActionProps>(node)
  const list = useLayoutList()
  const own = usePageAction(props.name)
  const model = list?.model
  if (model && (props.resource === undefined || props.resource === model.name)) return <ListActionButton {...props} model={model} items={list.items} className={className} />
  // An action of the page itself, or of a record page's block tree, on the item around it if any, else on the record
  if (own && props.resource === undefined) return <PageActionButton action={own} {...(props.label !== undefined && { label: props.label })} {...(props.variant !== undefined && { variant: props.variant })} {...(props.logo !== undefined && { logo: props.logo })} {...(className !== undefined && { className })} />
  return <ActionButton {...props} className={className} />
}
