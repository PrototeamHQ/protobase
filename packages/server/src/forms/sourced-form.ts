import { defaultFormPage, formPage, type LayoutNode } from '@protobase/layout'
import type { FormAsked, FormSource, FormTools, RecordAddress, SourcedForm } from '@protobase/schema'
import { defaultPerMinute } from '@protobase/schema/internal'
import type { Deps } from '../deps'
import { dayExpiry } from '../files/download-url'
import { heldFileUrl } from '../files/file-link'
import { badRequest, HttpProblem } from '../problem'
import { snapshotReadTransaction } from '../transactions'
import type { FieldError } from '../validate-body'
import type { ServedForm } from './check-forms'

const served = (name: string, { title, thanks, access, perMinute = defaultPerMinute, questions, layout, resource, view, ...sourced }: SourcedForm, reopens: boolean): ServedForm => ({
  template: { name, title, thanks, access, perMinute },
  sourced: { ...sourced, reopens },
  fields: questions,
  model: resource,
  view,
  tree: layout ? formPage(layout as LayoutNode) : defaultFormPage(questions),
})

/** What the app's form sources make their forms with. */
export const formTools = ({ files }: Pick<Deps, 'files'>): FormTools => ({ fileUrl: (file) => heldFileUrl(files, file, dayExpiry()) })

/**
 * The form at the address `asked` for, of the one source that has it. A name means one form, so an address two sources
 * have a form at opens and sends neither: answers could else end up in the other, as soon as the first has it no more.
 * One that was filled in is asked only of a source that says it opens those again (`reopens`).
 */
export const findSourcedForm = async ({ db, files, statementTimeoutMs }: Pick<Deps, 'db' | 'files' | 'statementTimeoutMs'>, sources: readonly FormSource[], asked: FormAsked) => {
  const able = asked.submission === undefined ? sources : sources.filter(({ reopens }) => reopens)
  if (able.length === 0) return
  const findAll = async (trx: Deps['db']) => {
    const forms: ServedForm[] = []
    for (const source of able) {
      const form = await source.find(trx, asked, formTools({ files }))
      if (form) forms.push(served(asked.name, form, source.reopens === true))
    }
    return forms
  }
  const found = await (db.isTransaction ? findAll(db) : snapshotReadTransaction(db, statementTimeoutMs, findAll))
  if (found.length > 1) throw new HttpProblem(409, 'form-name-taken', 'Conflict', `Two form sources of this app have a form "${asked.name}"; give one of them another name`)
  return found[0]
}

const notSavable = () => badRequest('invalid-submission', 'This form cannot be saved unfinished')

/** The field of a form's record that says whether it was sent, where it has one, with its value for `draft`. */
export const statusValue = ({ creates: { status } }: Pick<SourcedForm, 'creates'>, draft: boolean) => {
  if (!status && draft) throw notSavable()
  return status ? { [status.field]: draft ? status.draft : status.sent } : {}
}

/** The create a filled-in form is: of the record its answers go into, or of a template's target, whose fields they are. */
export const formWrite = ({ sourced, model }: ServedForm, answers: unknown, { draft = false, about }: { draft?: boolean; about?: readonly RecordAddress[] } = {}) => {
  if (!sourced && draft) throw notSavable()
  return sourced
    ? { resource: sourced.creates.resource, body: { ...sourced.creates.values, [sourced.creates.answers]: answers, ...statusValue(sourced, draft), ...(sourced.creates.about !== undefined && about && { [sourced.creates.about]: about }) } }
    : { resource: model.name, body: answers }
}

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
