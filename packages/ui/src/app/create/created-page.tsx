import type { LayoutNode } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { RenderNode } from '../pages/render-node'
import { RecordFormProvider, type RecordForm } from './record-form'
import { MadeLinks } from './made-links'
import type { MadeRecord } from './use-create-form'
import { text } from './messages'

type CreatedPageProps = { node: LayoutNode; model: ResourceModel; view: ViewModel | undefined; noun: string; collection: string; made: MadeRecord[]; values: Record<string, unknown>; data?: Record<string, unknown> }

const nothing = () => null

// The form as it was sent, for `@form.<field>` to read once more; it asks for nothing now
const sentForm = (sent: Record<string, unknown>, data: Record<string, unknown>): RecordForm => ({ values: sent, data, refused: new Set(), input: nothing, answered: nothing, fill: nothing })

/**
 * What the create page shows once its records are made, in place of the form (`<Created>`): its children, whose
 * `@form.<field>` reads what the form sent for the first record, such as a password the server keeps only a hash of, and
 * a link to each record made; for a form that posts to a function, `@data.<answer>` reads what it answered. Only this page holds what it shows: leaving it forgets it.
 */
export const CreatedPage = ({ node, model, view, noun, collection, made, values, data = {} }: CreatedPageProps) => {
  const [first] = made
  const title = typeof node.props.title === 'string' ? node.props.title : made.length === 0 ? text('sent') : text('created', { count: made.length, noun, collection })
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {(first || made.length === 0) && (
        <RecordFormProvider value={sentForm({ ...values, ...first?.sent }, data)}>
          {node.children.map((child, index) => (typeof child === 'string' ? child : <RenderNode key={index} node={child} />))}
        </RecordFormProvider>
      )}
      {made.length > 0 && <MadeLinks model={model} view={view} records={made.map(({ record }) => record)} />}
    </div>
  )
}
