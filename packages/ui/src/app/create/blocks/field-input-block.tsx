import type { FieldInputProps } from '@protobase/layout'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { useRecordForm } from '../record-form'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * One field of the record the form around it makes or edits, labelled, drawn by its field type's own editor: on a create
 * page, and on a record page, where it shows the value until the record is edited. Its own label and help stand in for
 * the view's.
 */
export const FieldInputBlock = ({ node }: BlockProps) => {
  const form = useRecordForm()
  const { source, label, help, control } = propsOf<FieldInputProps>(node)
  if (!form) return <Problem>{text('outsideForm', { name: source })}</Problem>
  return <>{form.input(source, { ...(shown(label) !== undefined && { label: shown(label) }), ...(shown(help) !== undefined && { help: shown(help) }), ...(control && { control }) })}</>
}
