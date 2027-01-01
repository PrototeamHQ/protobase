import { FieldIssue, type FileTaker } from '@protobase/schema'
import type { RequestAccess } from '../request-access'
import { ticketScope } from './attach'
import { accepts } from './media-types'
import { readTicket } from './ticket'

/** What an upload for the place `path` inside a JSON field is scoped to, as a field of its resource: the form that asked for it, and the place. */
export const placeInForm = (form: string, field: string, path: readonly string[]) => `${form}:${[field, ...path].join('.')}`

/** `.prepare()`'s `takeFile`: the stored URI of a file its caller uploaded for that place inside a JSON field. */
export const fileTaker = (access: RequestAccess): FileTaker => async (value, { form, field, path, accept = [] }) => {
  const refuse = (message: string) => new FieldIssue(field, message, path)
  const files = access.deps.files
  if (!files || typeof value !== 'string') throw refuse('Upload a file for this')
  const ticket = await readTicket(files.signer, value, ticketScope(access, placeInForm(form, field, path)), Math.floor(Date.now() / 1000))
  if (!ticket.ok) throw refuse(ticket.reason === 'expired' ? 'The upload expired; upload the file again' : 'Not a file uploaded for this; upload it first')
  const type = files.types.servedType(ticket.ref.path)
  if (!accepts(accept, type)) throw refuse(`This takes ${accept.join(', ')}; the file is ${type}`)
  return ticket.uri
}
