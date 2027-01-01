import type { FieldModel, FileProcessor, ResourceModel } from '@protobase/schema'
import type { Deps } from '../deps'
import { HttpProblem, badRequest } from '../problem'
import type { Entry } from '../registry'
import { requestAccess, requireOperation, writableFields, type RequestAccess } from '../request-access'
import { tenantScope } from '../tenant'
import type { Session } from '../types'
import { ticketScope } from './attach'
import { decideType } from './detect'
import { accepts, servedType } from './media-types'
import { ticketSeconds } from './runtime'
import type { FileStore } from './store'
import { issueTicket, type TicketScope } from './ticket'
import { FileTooLarge, incomingFile, limitedStream, readHead, tooLarge } from './upload-body'
import { plannedVariants, processImage, processesImage, storedPath } from './upload-images'
import { cleanName, tenantSegment, variantPath } from './uri'

/** How many first bytes processors get as `head`: enough for image headers, EXIF included. */
export const headBytes = 256 * 1024

// Written by the client only through the upload route: create or update on the resource, and write access to the field.
const uploadField = (access: RequestAccess, name: string | undefined): FieldModel => {
  if (!access.resolved.operations.create && !access.resolved.operations.update) requireOperation(access, 'update')
  const field = name !== undefined && Object.hasOwn(access.readable.fields, name) ? access.full.fields[name] : undefined
  if (!field?.file) throw badRequest('invalid-parameter', `"${name ?? ''}" is not a file field of ${access.entry.name}`, { errors: [{ parameter: 'field', message: 'Not a file field' }] })
  if (!writableFields(access, 'create').includes(field.name) && !writableFields(access, 'update').includes(field.name)) {
    throw badRequest('invalid-parameter', `"${field.name}" is read-only`, { errors: [{ parameter: 'field', message: 'Read-only' }] })
  }
  return field
}

type StoredUpload = { name: string; type: string; size: number; head: Uint8Array; store: FileStore; path: string }

type ProcessorSource = { meta: { file?: { derive?: Record<string, FileProcessor> } } }

// Each derived field's value: the processor's, or null when it does not handle this type. The field's own schema checks it.
const deriveValues = async (entry: Entry, field: FieldModel, input: StoredUpload) => {
  const source = entry.source.state.fields?.[field.name] as unknown as ProcessorSource | undefined
  const derived: Record<string, unknown> = {}
  for (const [target, processor] of Object.entries(source?.meta.file?.derive ?? {})) {
    const handles = !processor.accepts || accepts(processor.accepts, input.type)
    const value = handles
      ? await processor.run({
          name: input.name,
          type: input.type,
          size: input.size,
          head: input.head,
          read: async () => {
            const body = await input.store.read(input.path)
            if (!body) throw new Error(`The upload ${input.path} is gone from its store`)
            return body
          },
        })
      : null
    const schema = entry.source.state.fields?.[target]?.schema
    const normalized = value === undefined ? null : value
    if (schema && !schema.safeParse(normalized).success) throw new Error(`The processor for "${target}" of ${entry.name} returned ${JSON.stringify(normalized)}, which that field refuses`)
    derived[target] = normalized
  }
  return derived
}

/** What an upload is for: the file field it goes to, and who may use its ticket where. */
export type UploadTarget = {
  /** The resource the field is of, whose other fields take its derived values. */
  model: ResourceModel
  field: FieldModel
  scope: TicketScope
  /** The tenant whose folder it is stored in. */
  tenant?: string | number
  /** The values of the field's own processors. */
  derive?: (stored: StoredUpload) => Promise<Record<string, unknown>>
}

/**
 * Streams the one file of `request` to the field's provider and answers with a ticket for a write. The type is decided from the first bytes before anything is stored, a refused type gets 415 and a file over
 * `maxSize` 413. An image field then makes its variants and placeholder, and replaces the upload when it declares an
 * original; the field's processors compute its derived values, which the ticket carries signed with the variants. An
 * upload no write ever uses is deleted after the ticket expires, variants included.
 */
export const storeUpload = async (files: Deps['files'], { model, field, scope, tenant: tenantValue, derive }: UploadTarget, request: Request) => {
  if (!files) throw new Error(`"${model.name}" has file fields but no file runtime`)
  const { accept, maxSize, provider: providerName } = field.file!
  const provider = files.providers[providerName]!

  const incoming = await incomingFile(request, maxSize)
  const reader = incoming.body.getReader()
  const { head, complete } = await readHead(reader, headBytes)
  if (head.length > maxSize) {
    await reader.cancel()
    throw tooLarge(maxSize)
  }
  const name = cleanName(incoming.name)
  const decision = await decideType({ head, complete, name, accept, types: files.types, ...(incoming.declared && { declared: incoming.declared }) })
  if (!accepts(accept, decision.type)) {
    await reader.cancel()
    throw new HttpProblem(415, 'unsupported-type', 'Unsupported Media Type', `This field takes ${accept.join(', ')}; the file is ${decision.type}`, { detected: decision.type, accept })
  }

  const expires = Math.floor(Date.now() / 1000) + ticketSeconds
  const tenant = await tenantSegment(tenantValue)
  const base = `${tenant}/${crypto.randomUUID()}`
  const uploaded = `${base}.${decision.extension}`
  const path = storedPath(field.file!, base, decision)
  const variants = plannedVariants(field.file!, decision.type)
  const variantList = Object.entries(variants).map(([variant, extension]) => variantPath(path, variant, extension))
  // Scheduled first, so even an upload that fails half way is cleaned up, variants included; an hour past the ticket,
  // after any write using it.
  const due = new Date((expires + 3_600) * 1000)
  await files.schedule.add([
    { provider: providerName, path, due, ...(variantList.length > 0 && { variants: variantList }) },
    ...(uploaded === path ? [] : [{ provider: providerName, path: uploaded, due }]),
  ])
  let size: number
  try {
    size = (await provider.store.put(uploaded, limitedStream(head, reader, maxSize), { type: decision.type })).size
  } catch (error) {
    if (error instanceof FileTooLarge) throw tooLarge(maxSize)
    throw error
  }

  // An image the field resizes is stored as that from here on: its type, size and first bytes are the new image's.
  let stored: { type: string; size: number; head: Uint8Array } = { type: decision.type, size, head }
  let placeholder: string | undefined
  if (processesImage(field.file!, decision.type)) {
    if (!files.sharp) throw new Error(`${model.name}.${field.name} makes image variants or placeholders, but no sharp is configured`)
    const image = await processImage({ sharp: files.sharp, store: provider.store, file: field.file!, uploaded, path })
    if (image.replaced) stored = { type: servedType(path), size: image.replaced.size, head: image.replaced.data.subarray(0, headBytes) }
    placeholder = image.placeholder
  }

  const { placeholder: target, typeField, sizeField } = field.file!
  const derived = {
    ...(await derive?.({ name, ...stored, store: provider.store, path })),
    ...(target !== undefined && { [target]: placeholder ?? null }),
    ...(typeField !== undefined && { [typeField]: stored.type }),
    // A bigint field holds its value as text, as the API reads and writes it.
    ...(sizeField !== undefined && { [sizeField]: model.fields[sizeField]?.type === 'bigint' ? String(stored.size) : stored.size }),
  }
  const ref = { provider: providerName, path, name, size: stored.size, ...(variantList.length > 0 && { variants }) }
  const value = await issueTicket(files.signer, ref, derived, scope, expires)
  return { value, file: { name, type: stored.type, size: stored.size }, derived, ...(decision.corrected && { corrected: decision.corrected }) }
}

/** `POST /{resource}:upload?field=<field>`: stores one file for a file field the caller writes; see `storeUpload`. */
export const uploadFile = async (deps: Deps, entry: Entry, session: Session, request: Request) => {
  const access = await requestAccess(deps, entry, session)
  const field = uploadField(access, new URL(request.url).searchParams.get('field') ?? undefined)
  const tenant = tenantScope(entry, session)?.tenantValue
  return storeUpload(deps.files, { model: access.full, field, scope: ticketScope(access, field.name), ...(tenant !== undefined && { tenant }), derive: (stored) => deriveValues(entry, field, stored) }, request)
}
