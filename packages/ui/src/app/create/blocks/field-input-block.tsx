import { useEffect } from 'react'
import type { FieldInputProps } from '@protobase/layout'
import { propsOf, type BlockProps } from '../../pages/blocks/block-props'
import { Problem } from '../../pages/problem'
import { useScopeStack } from '../../pages/record-scope'
import { useStackConditions } from '../../pages/use-conditions'
import { useRecordForm } from '../record-form'
import { text } from '../messages'

const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * One field of the record the form around it makes or edits, labelled, drawn by its field type's own editor: on a create
 * page, and on a record page, where it shows the value until the record is edited. Its own label and help stand in for
 * the view's. A field it says is `required`, or while its condition holds, is refused empty when the form is sent.
 */
export const FieldInputBlock = ({ node }: BlockProps) => {
  const form = useRecordForm()
  const { source, label, help, control, required } = propsOf<FieldInputProps>(node)
  const [holds] = useStackConditions(typeof required === 'string' ? [required] : [], useScopeStack())
  const asked = required === true || holds === true
  const require = form?.require
  useEffect(() => (asked && require ? require(source) : undefined), [asked, require, source])
  if (!form) return <Problem>{text('outsideForm', { name: source })}</Problem>
  return <>{form.input(source, { ...(shown(label) !== undefined && { label: shown(label) }), ...(shown(help) !== undefined && { help: shown(help) }), ...(control && { control }), ...(required !== undefined && { required: asked }) })}</>
}
