import { useMemo } from 'react'
import { walkTree, type LayoutNode } from '@protobase/layout'
import { useHiddenFields } from '../../../create/hidden-fields'
import { useRecordForm } from '../../../create/record-form'
import { isEmptyValue } from '../../../create/use-create-form'

const isGiven = (value: unknown) => !isEmptyValue(value) && !(Array.isArray(value) && value.length === 0)

const fieldsIn = (pin: LayoutNode) => {
  const fields: string[] = []
  walkTree(pin, (node) => void (!node.custom && node.type === 'FieldInput' && fields.push(String(node.props.source))))
  return fields
}

/**
 * What the fields of a pin that show hold, for its mark on the picture: whether all are given, whether the server or the form
 * refused one, and the value to show in its place where it is one field of a type that reads as it is typed.
 */
export const usePinAnswer = (pin: LayoutNode, isPlain: (field: string) => boolean) => {
  const form = useRecordForm()
  const asked = useMemo(() => fieldsIn(pin), [pin])
  const hidden = useHiddenFields(pin)
  const fields = asked.filter((name) => !hidden.includes(name))
  const values = form?.values ?? {}
  const given = fields.length > 0 && fields.every((name) => isGiven(values[name]))
  return { given, refused: fields.some((name) => form?.refused.has(name)), ...(given && fields.length === 1 && isPlain(fields[0]!) && { value: String(values[fields[0]!]) }) }
}
