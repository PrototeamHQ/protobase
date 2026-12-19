import type { LayoutNode } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { recordId, recordKey } from '../../live/model-helpers'
import { Section } from '../../record-view'
import { RenderNode } from '../pages/render-node'
import { RecordFormProvider, type RecordForm } from './record-form'
import { useRecordTitle } from '../titles/record-titles'
import { AppLink } from '../use-app-address'
import type { MadeRecord } from './use-create-form'
import { text } from './messages'

type CreatedPageProps = { node: LayoutNode; model: ResourceModel; view: ViewModel | undefined; noun: string; collection: string; made: MadeRecord[]; values: Record<string, unknown> }

const nothing = () => null

// The form as it was sent, for `@form.<field>` to read once more; it asks for nothing now
const sentForm = (sent: Record<string, unknown>): RecordForm => ({ values: sent, data: {}, refused: new Set(), input: nothing, answered: nothing, fill: nothing })

/**
 * What the create page shows once its records are made, in place of the form (`<Created>`): its children, whose
 * `@form.<field>` reads what the form sent for the first record, such as a password the server keeps only a hash of, and
 * a link to each record made. Only this page holds what it shows: leaving it forgets it.
 */
export const CreatedPage = ({ node, model, view, noun, collection, made, values }: CreatedPageProps) => {
  const titleOf = useRecordTitle()
  const [first] = made
  const title = typeof node.props.title === 'string' ? node.props.title : text('created', { count: made.length, noun, collection })
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
      <h1 className="text-title font-semibold text-foreground">{title}</h1>
      {first && (
        <RecordFormProvider value={sentForm({ ...values, ...first.sent })}>
          {node.children.map((child, index) => (typeof child === 'string' ? child : <RenderNode key={index} node={child} />))}
        </RecordFormProvider>
      )}
      <Section title={text('createdLinks')}>
        <ul className="flex flex-col gap-2">
          {made.map(({ record }) => {
            const key = recordKey(model, record)
            const id = recordId(model, record)
            return (
              <li key={id}>
                <AppLink to={{ kind: 'record', resource: model.name, key }} className="text-primary-text hover:underline">
                  {text('open', { title: titleOf(model, view, record, id) })}
                </AppLink>
              </li>
            )
          })}
        </ul>
      </Section>
    </div>
  )
}
