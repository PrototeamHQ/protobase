import { defaultFormPage } from '@protobase/layout'
import type { FormAsked, FormSource, RecordAddress, SourcedForm } from '@protobase/schema'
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

/**
 * The form at the address `asked` for, of the one source that has it. A name means one form, so an address two sources
 * have a form at opens and sends neither: answers could else end up in the other, as soon as the first has it no more.
 */
export const findSourcedForm = async ({ db, statementTimeoutMs }: Pick<Deps, 'db' | 'statementTimeoutMs'>, sources: readonly FormSource[], asked: FormAsked) => {
  if (sources.length === 0) return
  const found = await snapshotReadTransaction(db, statementTimeoutMs, async (trx) => {
    const forms: SourcedForm[] = []
    for (const source of sources) {
      const form = await source.find(trx, asked)
      if (form) forms.push(form)
    }
    return forms
  })
  if (found.length > 1) throw new HttpProblem(409, 'form-name-taken', 'Conflict', `Two form sources of this app have a form "${asked.name}"; give one of them another name`)
  return found[0] && served(asked.name, found[0])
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
