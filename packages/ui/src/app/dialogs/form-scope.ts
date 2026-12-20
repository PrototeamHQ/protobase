import { scopeValue, statePathsIn, type ValueScope } from '@protobase/layout'
import { useMemo } from 'react'
import { useStateValues } from '../state/use-state-values'
import { fillText, valueText } from '@protobase/schema/internal'
import { usePageParamValues } from '../pages/page-params'
import { useScopeStack, valueScopeOf } from '../pages/record-scope'
import { useFormScope } from './flow-form'

/**
 * The values a path reads where a block draws: the records around it, the page's parameters, and the dialog's `@form`
 * and `@data`; with `reads`, what the block fills from, such as its props, the state its paths name too, `@form.valid`
 * or `@action.merge.running`, so it draws again when one of those changes and for no other state. The dialog's answers
 * come from its form's context, so a change of one draws every block of the dialog that reads this again.
 */
export const useValueScope = (reads?: unknown): ValueScope => {
  const stack = useScopeStack()
  const params = usePageParamValues()
  const paths = useMemo(() => (reads === undefined ? [] : statePathsIn(reads)), [reads])
  const state = useStateValues(paths)
  const form = useFormScope()
  return useMemo(() => ({ ...valueScopeOf(stack), params, ...form, state }), [stack, params, form, state])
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
