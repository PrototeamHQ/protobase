import type { ViewModel } from '@protobase/schema'

/**
 * What a view's list names to call as a card or row is dragged that the app has no API function of: its `drag.rule`,
 * and the `call` and `undo` of each column of its `drag.board` calls. Each says where it is.
 */
export const dragFunctionProblems = (views: readonly ViewModel[], functions: ReadonlySet<string>): string[] =>
  views.flatMap((view) => {
    const drag = view.list?.drag
    if (!drag) return []
    const at = `View "${view.resource}" list drag`
    const missing = (place: string, name: string) => (functions.has(name) ? [] : [`${at}: ${place} calls "${name}", which is no API function of the app; add functions/${name}.ts`])
    const rule = drag.rule === undefined ? [] : missing('rule', drag.rule)
    const board = typeof drag.board === 'object' && 'calls' in drag.board ? drag.board.calls : {}
    const calls = Object.entries(board).flatMap(([column, { call, undo }]) => [...missing(`board column "${column}"`, call), ...(undo === undefined ? [] : missing(`board column "${column}" undo`, undo))])
    return [...rule, ...calls]
  })

/** Throws one error listing each function a view's dragging calls that the app does not have. */
export const checkDragFunctions = (views: readonly ViewModel[], functions: ReadonlySet<string>) => {
  const problems = dragFunctionProblems(views, functions)
  if (problems.length > 0) throw new Error(`The lists' dragging calls functions the app does not have:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
