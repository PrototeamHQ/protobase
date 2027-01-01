import type { Deps } from '../deps'
import { ticketScope } from '../files/attach'
import { placeInForm } from '../files/take-file'
import { storeUpload } from '../files/upload'
import { badRequest, HttpProblem } from '../problem'
import type { RequestAccess } from '../request-access'
import { tenantScope } from '../tenant'
import type { ServedForm } from './check-forms'

const notAFile = (question: string) => badRequest('invalid-parameter', `"${question}" is not a question of this form that takes a file`, { errors: [{ parameter: 'field', message: 'Not a question that takes a file' }] })

/**
 * Stores a file for one question of a form that keeps its answers in a JSON field, and answers with a ticket that only
 * its sender's answer to that question may use. `access` is theirs, as the one who may send the form; a public form has
 * none and takes no files, as anyone could fill the storage. That is every form of the config, which also takes no file field.
 */
export const uploadAnswer = async (deps: Deps, { template, sourced, model }: ServedForm, access: RequestAccess | undefined, request: Request) => {
  if (!access || !sourced) throw new HttpProblem(403, 'permission-denied', 'Forbidden', 'A public form takes no files')
  const question = new URL(request.url).searchParams.get('field') ?? ''
  const field = Object.hasOwn(model.fields, question) ? model.fields[question]! : undefined
  if (!field?.file) throw notAFile(question)
  const tenant = tenantScope(access.entry, access.session)?.tenantValue
  return storeUpload(deps.files, { model, field, scope: ticketScope(access, placeInForm(template.name, sourced.creates.answers, [question])), ...(tenant !== undefined && { tenant }) }, request)
}
