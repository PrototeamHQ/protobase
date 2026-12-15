import type { FieldModel, ResourceModel } from '@protobase/schema'
import { displayValue } from '../../live/display-value'
import { useShownWidget } from '../field-types/shown-widget'
import { WidgetPart } from '../field-types/widget-part'
import { useAdminMeta } from '../meta-gate'

type RowValueProps = { model: ResourceModel; field: FieldModel; value: unknown }

// The value as plain text on one line, with the view's hints; nothing when it is empty.
const RowText = ({ model, field, value }: RowValueProps) => {
  const { views } = useAdminMeta()
  if (value === null || value === undefined || value === '') return null
  return <span className="truncate">{displayValue(field, value, views[model.name]?.fields[field.name])}</span>
}

/**
 * A stored value as a sidebar row shows it, inside the row's link: the `row` part of the field type the view chooses,
 * else plain text, never a link of its own.
 */
export const RowValue = (props: RowValueProps) => {
  const { views } = useAdminMeta()
  const shown = useShownWidget(props.field, views[props.model.name]?.fields[props.field.name])
  const text = <RowText {...props} />
  return shown ? <WidgetPart shown={shown} part="row" field={props.field} value={props.value} fallback={text} /> : text
}
