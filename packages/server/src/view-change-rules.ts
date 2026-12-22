import { flowStepProblems, rootedConditionProblems } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { goErrors } from './check-flows'

// A choice field's change rules (`r.verdict.onChange([...])`) are checked as the server starts: the field is a choice,
// each rule's condition reads the record, the fields its dialog asks for are the record's own and writable, and its
// calls name functions the app has, and its go step an address the app has.

const choices: ReadonlySet<string> = new Set(['enum', 'boolean', 'relation'])

type ChangeRuleCheck = { models: Record<string, ResourceModel>; functions: ReadonlySet<string>; pages: ReadonlySet<string>; createPages: ReadonlySet<string> }

/** Throws one error listing every problem of the views' change rules. */
export const checkChangeRules = (views: readonly ViewModel[], { models, functions, pages, createPages }: ChangeRuleCheck) => {
  const problems = views.flatMap((view) => {
    const model = models[view.resource]
    if (!model) return []
    return Object.entries(view.fields).flatMap(([name, hints]) =>
      (hints.onChange ?? []).flatMap((rule, index) => {
        const at = `View "${view.resource}" field "${name}" onChange rule ${index + 1}`
        const field = model.fields[name]
        const own = [
          ...(field && !choices.has(field.type) ? [`"${name}" is ${field.type}, but a change rule takes a choice field, an enum, a boolean or a relation, whose change is one pick`] : []),
          ...(rule.when === undefined ? [] : rootedConditionProblems(rule.when, view.resource, rule.root, models)),
          ...(rule.fields ?? []).flatMap((asked) => {
            const target = model.fields[asked]
            if (!target) return [`fields: "${asked}" is no field of ${view.resource}`]
            return target.readOnly ? [`fields: "${asked}" is read-only, so the dialog cannot set it`] : []
          }),
          ...flowStepProblems(rule.then ?? [], model, [], (fn) => functions.has(fn)).map((problem) => `then: ${problem}`),
          ...goErrors(rule.then ?? [], { models, pages, createPages }).map((problem) => `then: ${problem}`),
        ]
        return own.map((problem) => `${at}: ${problem}`)
      }),
    )
  })
  if (problems.length > 0) throw new Error(`The fields' change rules do not match the app:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
