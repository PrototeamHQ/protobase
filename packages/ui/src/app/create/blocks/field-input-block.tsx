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
 * the view's. A field it says is `required`, or while its condition holds, is refused empty when the form is sent; while
 * its `disabled` condition holds, it shows disabled and is sent empty.
 */
export const FieldInputBlock = ({ node }: BlockProps) => {
  const form = useRecordForm()
  const { source, label, help, control, required, disabled, regenerate, plain } = propsOf<FieldInputProps>(node)
  const conditions = [...(typeof required === 'string' ? [required] : []), ...(typeof disabled === 'string' ? [disabled] : [])]
  const holding = useStackConditions(conditions, useScopeStack())
  const asked = required === true || (typeof required === 'string' && holding[0] === true)
  const off = typeof disabled === 'string' && holding.at(-1) === true
  const { require, disable } = form ?? {}
  useEffect(() => (asked && !off && require ? require(source) : undefined), [asked, off, require, source])
  useEffect(() => (off && disable ? disable(source) : undefined), [off, disable, source])
  if (!form) return <Problem>{text('outsideForm', { name: source })}</Problem>
  return <>{form.input(source, { ...(shown(label) !== undefined && { label: shown(label) }), ...(shown(help) !== undefined && { help: shown(help) }), ...(control && { control }), ...(required !== undefined && { required: asked && !off }), ...(off && { disabled: true }), ...(shown(regenerate) !== undefined && { regenerate: shown(regenerate) }), ...(plain === true && { plain: true }) })}</>
}
