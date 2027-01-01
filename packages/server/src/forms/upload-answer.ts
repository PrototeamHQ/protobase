import type { Deps } from '../deps'
import { ticketScope } from '../files/attach'
import { placeInField } from '../files/take-file'
import { storeUpload } from '../files/upload'
import { badRequest, HttpProblem } from '../problem'
import { requestAccess, requireOperation } from '../request-access'
import { tenantScope } from '../tenant'
import type { Session } from '../types'
import type { ServedForm } from './check-forms'

const notAFile = (question: string) => badRequest('invalid-parameter', `"${question}" is not a question of this form that takes a file`, { errors: [{ parameter: 'field', message: 'Not a question that takes a file' }] })

/**
 * Stores a file for one question of a form that keeps its answers in a JSON field, for whoever may send that form, and
 * answers with a ticket that only their answer to that question may use. A public form takes no files: anyone could fill
 * the storage.
 */
export const uploadAnswer = async (deps: Deps, { template, sourced, model }: ServedForm, session: Session, request: Request) => {
  if (template.access === 'public' || !sourced) throw new HttpProblem(403, 'permission-denied', 'Forbidden', 'A public form takes no files')
  const question = new URL(request.url).searchParams.get('field') ?? ''
  const field = Object.hasOwn(model.fields, question) ? model.fields[question]! : undefined
  if (!field?.file) throw notAFile(question)
  const entry = deps.registry.find(sourced.creates.resource)!
  const access = await requestAccess(deps, entry, session)
  requireOperation(access, 'create')
  const tenant = tenantScope(entry, session)?.tenantValue
  return storeUpload(deps.files, { model, field, scope: ticketScope(access, placeInField(sourced.creates.answers, [question])), ...(tenant !== undefined && { tenant }) }, request)
}
