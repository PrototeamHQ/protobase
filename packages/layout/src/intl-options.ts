import { dateFieldText } from './field-format'
import type { DateFieldProps } from './inline-fields'
import type { LayoutValue } from './node'

/**
 * Whether Intl takes the locales and the options in the prop `name` of a field component of `type`, tried through the
 * formatter the component draws with: a date-only one refuses timeStyle, a time-only one dateStyle.
 */
export const intlTakes = (type: string, props: Record<string, LayoutValue>, name: string) => {
  try {
    if (type === 'NumberField') new Intl.NumberFormat(props.locales as string | string[] | undefined, props[name] as Intl.NumberFormatOptions | undefined)
    else dateFieldText(0, { ...(props as DateFieldProps), options: props[name] as DateFieldProps['options'] }, { now: 0, relative: String })
    return true
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) return false
    throw error
  }
}
