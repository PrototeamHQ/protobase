import { useEffect } from 'react'
import { countedText, scopeValue, type CreatedProps, type LayoutNode } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import type { AppAddress, ResourceModel, ViewModel } from '@protobase/schema'
import { cn } from '../../lib/cn'
import { buttonClass } from '../../primitives/button'
import { propsOf } from '../pages/blocks/block-props'
import { RecordScope } from '../pages/record-scope'
import { RenderNode } from '../pages/render-node'
import { PageStateStores } from '../state/page-state'
import { useStackConditions } from '../pages/use-conditions'
import { AppLink, useAppAddress } from '../use-app-address'
import { RecordFormProvider, type RecordForm } from './record-form'
import { MadeLinks } from './made-links'
import type { MadeRecord } from './use-create-form'
import { text } from './messages'

type CreatedPageProps = {
  node: LayoutNode
  model: ResourceModel
  view: ViewModel | undefined
  noun: string
  collection: string
  made: MadeRecord[]
  values: Record<string, unknown>
  data?: Record<string, unknown>
  /** What the function the form posts to answered, which its children sit in; the first record made otherwise. */
  answer?: unknown
  /** Where the page goes when its `when` does not hold: the record made, or the list of several. */
  opens?: AppAddress
}

const nothing = () => null

// The form as it was sent, for `@form.<field>` to read once more; it asks for nothing now
const sentForm = (sent: Record<string, unknown>, data: Record<string, unknown>): RecordForm => ({ values: sent, data, refused: new Set(), input: nothing, answered: nothing, fill: nothing })

/**
 * What the create page shows once its records are made, in place of the form (`<Created>`): its children, in the answer,
 * the first record made or what the form's function answered, whose `@form.<field>` reads what the form sent for the
 * first record, such as a password the server keeps only a hash of, and a link to each record made, or its `open`
 * button. While its `when` does not hold for what was sent, it opens the records instead. Only this page holds what it
 * shows: leaving it forgets it.
 */
export const CreatedPage = (props: CreatedPageProps) => {
  const { made, values, data = {} } = props
  return (
    <RecordFormProvider value={sentForm({ ...values, ...made[0]?.sent }, data)}>
      <ShownWhen {...props} />
    </RecordFormProvider>
  )
}

const ShownWhen = (props: CreatedPageProps) => {
  const { when } = propsOf<CreatedProps>(props.node)
  const { go } = useAppAddress()
  const [holds] = useStackConditions(typeof when === 'string' ? [when] : [], [])
  const skipped = typeof when === 'string' && holds === false && props.opens !== undefined
  useEffect(() => {
    if (skipped) go(props.opens!, { replace: true })
  }, [skipped])
  if (typeof when === 'string' && holds !== true) return null
  return <Shown {...props} />
}

const Shown = ({ node, model, view, noun, collection, made, values, answer, opens }: CreatedPageProps) => {
  const { title, open } = propsOf<CreatedProps>(node)
  const [first] = made
  const sent = { ...values, ...first?.sent }
  const count = Math.max(made.length, 1)
  const slots = (shown: string) => fillText(shown, (path) => valueText(scopeValue({ stack: [], form: sent }, path)))
  const own = countedText(title, count)
  const heading = own !== undefined ? slots(own) : made.length === 0 ? text('sent') : text('created', { count: made.length, noun, collection })
  const button = countedText(open, made.length)
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
      {/* Its parts share one page's state, so an `Open` and a sibling `Show` of `@open` meet */}
      <PageStateStores>
        <RecordScope value={{ item: answer ?? first?.record ?? {} }}>{node.children.map((child, index) => (typeof child === 'string' ? child : <RenderNode key={index} node={child} />))}</RecordScope>
      </PageStateStores>
      {made.length > 0 && button !== undefined && opens && (
        <div>
          <AppLink to={opens} className={cn(buttonClass({ variant: 'primary' }), 'max-sm:min-h-11')}>
            {slots(button)}
          </AppLink>
        </div>
      )}
      {made.length > 0 && button === undefined && <MadeLinks model={model} view={view} records={made.map(({ record }) => record)} />}
    </div>
  )
}
