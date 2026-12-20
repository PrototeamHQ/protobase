import { lineOf, scopeValue, type TextLines } from '@protobase/layout'
import { useValueScope } from '../dialogs/form-scope'
import { useScopeStack } from '../pages/record-scope'
import { useStackConditions } from '../pages/use-conditions'

/**
 * The text `lines` shows where it draws, the first of its lines whose `when` holds, its `{{…}}` filled; none without
 * lines or when none holds. It draws again only when a state its lines name changes, such as `@form.sending`.
 */
export const useLine = (lines: TextLines | undefined): string | undefined => {
  const scope = useValueScope(lines)
  return lines === undefined ? undefined : lineOf(lines, (path) => scopeValue(scope, path))
}

/** Whether the condition `when` holds where it draws, such as `NOT @form.valid`; false without one, or while what it reads loads. */
export const useHolds = (when: string | undefined): boolean => {
  const [holds] = useStackConditions(when === undefined ? [] : [when], useScopeStack())
  return holds === true
}

/** `lines`' text where it draws, or `fallback` when it has none that holds, such as a dialog button's words. */
export const LineText = ({ lines, fallback }: { lines: TextLines | undefined; fallback: string }) => <>{useLine(lines) ?? fallback}</>
