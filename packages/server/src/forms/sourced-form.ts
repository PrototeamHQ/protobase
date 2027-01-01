import { defaultFormPage } from '@protobase/layout'
import type { FormSource, RecordAddress, SourcedForm } from '@protobase/schema'
import { defaultPerMinute } from '@protobase/schema/internal'
import type { Deps } from '../deps'
import { HttpProblem } from '../problem'
import { snapshotReadTransaction } from '../transactions'
import type { FieldError } from '../validate-body'
import type { ServedForm } from './check-forms'

const served = (name: string, { title, thanks, access, perMinute = defaultPerMinute, questions, resource, view, ...sourced }: SourcedForm): ServedForm => ({
  template: { name, title, thanks, access, perMinute },
  sourced,
  fields: questions,
  model: resource,
  view,
  tree: defaultFormPage(questions),
})

/** The form at `name` of the first source that has it. */
export const findSourcedForm = async ({ db, statementTimeoutMs }: Pick<Deps, 'db' | 'statementTimeoutMs'>, sources: readonly FormSource[], name: string, version?: string) => {
  for (const source of sources) {
    const form = await snapshotReadTransaction(db, statementTimeoutMs, (trx) => source.find(trx, { name, ...(version !== undefined && { version }) }))
    if (form) return served(name, form)
  }
  return undefined
}

/** The create a filled-in form is: of the record its answers go into, or of a template's target, whose fields they are. */
export const formWrite = ({ sourced, model }: ServedForm, answers: unknown, about?: readonly RecordAddress[]) =>
  sourced
    ? { resource: sourced.creates.resource, body: { ...sourced.creates.values, [sourced.creates.answers]: answers, ...(sourced.creates.about !== undefined && about && { [sourced.creates.about]: about }) } }
    : { resource: model.name, body: answers }

/** `problem` as the form shows it: what is wrong with an answer named by its question, in place of the field that takes them all. */
export const atQuestion = ({ creates }: Pick<SourcedForm, 'creates'>, problem: HttpProblem) => {
  const errors = problem.extras.errors as FieldError[] | undefined
  if (!errors) return problem
  const named = errors.map((error) => {
    const [question, ...path] = error.field === creates.answers ? error.path ?? [] : []
    if (question === undefined) return error
    const { path: _, ...rest } = error
    return { ...rest, field: String(question), ...(path.length > 0 && { path }) }
  })
  return new HttpProblem(problem.status, problem.slug, problem.title, problem.detail, { ...problem.extras, errors: named }, problem.headers)
}
