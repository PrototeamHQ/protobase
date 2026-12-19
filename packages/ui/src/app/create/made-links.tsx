import type { ResourceModel, ViewModel } from '@protobase/schema'
import { recordId, recordKey } from '../../live/model-helpers'
import { Section } from '../../record-view'
import { useRecordTitle } from '../titles/record-titles'
import { AppLink } from '../use-app-address'
import { text } from './messages'

/** A link to each record a form made, by its title, to its own page. */
export const MadeLinks = ({ model, view, records }: { model: ResourceModel; view: ViewModel | undefined; records: ReadonlyArray<Record<string, unknown>> }) => {
  const titleOf = useRecordTitle()
  return (
    <Section title={text('createdLinks')}>
      <ul className="flex flex-col gap-2">
        {records.map((record) => {
          const id = recordId(model, record)
          return (
            <li key={id}>
              <AppLink to={{ kind: 'record', resource: model.name, key: recordKey(model, record) }} className="text-primary-text hover:underline">
                {text('open', { title: titleOf(model, view, record, id) })}
              </AppLink>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
