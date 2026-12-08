import { scopeValue, type ValueScope } from '@protobase/layout'
import { fillText, valueText } from '@protobase/schema/internal'
import { usePageParamValues } from '../pages/page-params'
import { useScopeStack, valueScopeOf } from '../pages/record-scope'
import { useFormScope } from './flow-form'

/** The values a path reads where a block draws: the records around it, the page's parameters, and the dialog's `@form` and `@data`. */
export const useValueScope = (): ValueScope => {
  const stack = useScopeStack()
  const params = usePageParamValues()
  return { ...valueScopeOf(stack), params, ...useFormScope() }
}

/**
 * A prop's value where it draws: a value that is one whole `{{path}}` the path's value itself, so a list stays a list,
 * and a text with slots in it that text with them filled.
 */
export const filledValue = (scope: ValueScope, value: unknown, whole: (text: string) => string | undefined) => {
  if (typeof value !== 'string') return value
  const path = whole(value)
  return path === undefined ? fillText(value, (inner) => valueText(scopeValue(scope, inner))) : scopeValue(scope, path)
}
