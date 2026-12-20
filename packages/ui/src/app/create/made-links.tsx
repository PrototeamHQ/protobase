import type { ResourceModel, ViewModel } from '@protobase/schema'
import { recordId, recordKey } from '../../live/model-helpers'
import { Section } from '../../record-view'
import { useAdminMeta } from '../meta-gate'
import { useRecordTitle } from '../titles/record-titles'
import { usePickedLabels } from '../use-picked-labels'
import { AppLink } from '../use-app-address'
import { text } from './messages'

type MadeLinksProps = {
  model: ResourceModel
  view: ViewModel | undefined
  records: ReadonlyArray<Record<string, unknown>>
  /** A relation field of the records whose record each line links too, after "on", such as the host an operation runs on. */
  related?: string
}

/** A link to each record a form made, by its title, to its own page, and to the record its `related` field points at. */
export const MadeLinks = ({ model, view, records, related }: MadeLinksProps) => {
  const titleOf = useRecordTitle()
  const { resources, views } = useAdminMeta()
  const field = related === undefined ? undefined : model.fields[related]
  const target = field?.relation ? resources[field.relation.resource] : undefined
  const keyOf = (record: Record<string, unknown>) => (related === undefined || record[related] === null || record[related] === undefined ? undefined : String(record[related]))
  // The names of the records they point at, read in one go
  const labels = usePickedLabels(target ?? model, target ? views[target.name] : view, target ? records.flatMap((record) => keyOf(record) ?? []) : [])
  return (
    <Section title={text('createdLinks')}>
      <ul className="flex flex-col gap-2">
        {records.map((record) => {
          const id = recordId(model, record)
          const other = target ? keyOf(record) : undefined
          const made = (
            <AppLink to={{ kind: 'record', resource: model.name, key: recordKey(model, record) }} className="text-primary-text hover:underline">
              {other === undefined ? text('open', { title: titleOf(model, view, record, id) }) : titleOf(model, view, record, id)}
            </AppLink>
          )
          if (other === undefined || !target) return <li key={id}>{made}</li>
          return (
            <li key={id}>
              {text.rich('madeOn', {
                made,
                related: (
                  <AppLink to={{ kind: 'record', resource: target.name, key: other }} className="text-primary-text hover:underline">
                    {labels.get(other) ?? other}
                  </AppLink>
                ),
              })}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
