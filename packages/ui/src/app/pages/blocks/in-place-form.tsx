import { useState } from 'react'
import type { InPlaceFormProps } from '@protobase/layout'
import { InPlaceForm } from '../../create/in-place-form'
import { useCreateForm } from '../../create/use-create-form'
import { useAdminMeta, usePermissions } from '../../meta-gate'
import { can } from '../../permissions'
import { useLayoutRecord } from '../record-scope'
import { useRefreshResource } from '../use-layout-data'
import { propsOf, type BlockProps } from './block-props'

type FormProps = Omit<InPlaceFormProps, 'resource' | 'values'> & { resource: string; values: NonNullable<InPlaceFormProps['values']>; onCreated: () => void }

// Its values start the fields the form shows, and go with each create whatever fields it shows, as a ModalForm's do
const Form = ({ resource, fields, submit, values, onCreated }: FormProps) => {
  const form = useCreateForm({ resource, values: textValues(values), sent: values, onCreated, feedback: 'toast' })
  return <InPlaceForm form={form} fields={fields} submit={submit} />
}

// The values a create starts with, as text, the way a create address gives them
const textValues = (values: InPlaceFormProps['values']) =>
  Object.fromEntries(Object.entries(values ?? {}).flatMap(([name, value]) => (value === null || value === undefined || typeof value === 'object' ? [] : [[name, String(value)]])))

/**
 * A create form of `resource`, by default the record around it's, drawn where it sits, such as in a focus page's panel:
 * the fields it names, `values` sent with each create, and its submit button. Once the record is made it starts empty
 * again, and the reads of the resource on the page are read again.
 */
export const InPlaceFormBlock = ({ node }: BlockProps) => {
  const props = propsOf<InPlaceFormProps>(node)
  const scope = useLayoutRecord()
  const resource = props.resource ?? scope?.model.name ?? ''
  const model = useAdminMeta().resources[resource]
  const permissions = usePermissions(resource)
  const refresh = useRefreshResource()
  // Each record made starts a new form
  const [made, setMade] = useState(0)
  if (!model || !can(permissions, 'create')) return null
  return (
    <Form
      key={made}
      resource={resource}
      fields={props.fields}
      submit={props.submit}
      values={props.values ?? {}}
      onCreated={() => {
        void refresh(resource)
        setMade((count) => count + 1)
      }}
    />
  )
}
