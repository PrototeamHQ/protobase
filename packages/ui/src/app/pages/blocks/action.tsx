import { useLayoutList } from '../layout-list'
import { propsOf, type BlockProps } from './block-props'
import { ActionButton } from './action-button'
import { ListActionButton } from './list-action'
import { PageActionButton } from './page-action'
import type { DrawnActionProps } from './drawn-action'
import { usePageAction } from '../page-actions'
import { useMemo, useRef, useState } from 'react'
import { ActionLookProvider } from '../action-look'
import { lineOf, scopeValue, type ActionProps } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import { reportError } from '../../error-reporting'
import { ActionOutcomeProvider, useActionGroup, type ActionRan } from '../action-outcome'
import { AskAnchorProvider } from '../ask-anchor'
import { useValueScope } from '../../dialogs/form-scope'
import { text } from '../messages'

/**
 * An Action block: its button, on the record around it, or, directly in a list of records and naming no other resource,
 * on each record of that list. With `failure` or `ran`, it says itself how its button's run went, beside the button:
 * a failure under it, or before it on its left.
 */
export const ActionBlock = (block: BlockProps) => {
  const { failure, report, ran, ask, keep, size = 'sm', spinner = true, pressable = false } = propsOf<ActionProps>(block.node)
  const look = useMemo(() => ({ size, spinner, pressable }), [size, spinner, pressable])
  const anchor = useRef<HTMLSpanElement>(null)
  const values = useValueScope()
  const [failed, setFailed] = useState<unknown>()
  // What the run's calls answered, once it ran; its line is filled as it draws, so it reads the record as it is now
  const [ranWith, setRanWith] = useState<{ answers: ActionRan['answers'] }>()
  // Each Action answers for its own button alone, so an Action in a dialog it opens takes nothing of this one's; what it
  // says none of itself goes to the ActionGroup around it, if any
  const group = useActionGroup()
  const outcome = {
    ...(group?.failed && { failed: group.failed }),
    ...(group?.ran && { ran: group.ran }),
    ...(group?.busy && { busy: group.busy }),
    ...((failure !== undefined || report === true) && {
      failed: (error: unknown) => {
        if (report === true) reportError(error)
        if (failure !== 'below' && failure !== 'before') return false
        setFailed(error)
        return true
      },
    }),
    ...(ran !== undefined && {
      // Its slots read the record around it and what the flow's calls answered
      ran: ({ answers }: ActionRan) => {
        setRanWith({ answers })
        return true
      },
    }),
  }
  const answers = ranWith?.answers
  const done = ranWith && ran !== undefined ? lineOf(ran, (path) => scopeValue(answers ? { ...values, form: answers.form, data: answers.data } : values, path)) : undefined
  const button = (
    <ActionLookProvider value={look}>
      <ActionOutcomeProvider value={outcome}><OneAction {...block} /></ActionOutcomeProvider>
    </ActionLookProvider>
  )
  // One that asks in a popover drops it from the span around its button, which places it
  const shown =
    ask === 'popover' ? (
      <AskAnchorProvider value={{ element: anchor, ...(keep !== undefined && { keep }) }}>
        <span ref={anchor} className="relative inline-flex">
          {button}
        </span>
      </AskAnchorProvider>
    ) : (
      <AskAnchorProvider value={keep === undefined ? undefined : { keep }}>{button}</AskAnchorProvider>
    )
  if (failure !== 'below' && failure !== 'before' && ran === undefined) return shown
  const said = failed !== undefined && (
    <span role="alert" className="text-xs text-danger-text">
      {failed instanceof Error ? failed.message : text('somethingWrong')}
    </span>
  )
  return (
    // A new press clears what the last run said, which this run says again
    <span
      className="inline-flex flex-col items-start gap-1"
      onClickCapture={() => {
        setFailed(undefined)
        setRanWith(undefined)
      }}
    >
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        {failure === 'before' && said}
        {shown}
        {done !== undefined && (
          <span role="status" className="text-sm text-muted-foreground">
            {done}
          </span>
        )}
      </span>
      {failure === 'below' && said}
    </span>
  )
}

const OneAction = ({ node, className }: BlockProps) => {
  // Its label's lines are the one that holds already, as the tree's renderer filled it
  const { label: drawn, ...written } = propsOf<ActionProps>(node)
  const values = useValueScope()
  // Its label's slots read the item or record around it, such as "Approve route {{subnet}}" on each row
  const props: DrawnActionProps = typeof drawn === 'string' ? { ...written, label: fillText(drawn, (path) => valueText(scopeValue(values, path))) } : written
  const list = useLayoutList()
  const own = usePageAction(props.name)
  const model = list?.model
  if (model && (props.resource === undefined || props.resource === model.name)) return <ListActionButton {...props} model={model} items={list.items} className={className} />
  // An action of the page itself, or of a record page's block tree, on the item around it if any, else on the record
  if (own && props.resource === undefined) return <PageActionButton action={own} {...(props.label !== undefined && { label: props.label })} {...(props.variant !== undefined && { variant: props.variant })} {...(props.logo !== undefined && { logo: props.logo })} {...(props.logoTint !== undefined && { logoTint: props.logoTint })} {...(className !== undefined && { className })} />
  return <ActionButton {...props} className={className} />
}
