import type { ResourceModel } from '../model'
import type { ResolvedAccess } from './resolve'

/**
 * The resource as one user may see it: only readable fields remain, and a field is `readOnly`
 * unless it is writable on create or update. `search` (and `searchMatch`) shrinks to readable fields, and `tenant` (with
 * `tenantAcross`), `softDelete`, `owner` and `author` are dropped when their field is hidden, `lookups` keep the readable ones, `readers` those readable whose every field they read is too, `position` when its field or its `within` is, and each of `parents` whose field is. The event catalogue, whose conditions may use any
 * field, is dropped. Key columns always stay,
 * because records are addressed by them.
 *
 * Use the restricted model for everything user-facing (checking filters, sorts, queries,
 * OpenAPI, `/meta`), so hidden fields cannot be referenced at all. Row filters from access
 * rules (`access.rowFilter`) are checked against the full model instead and kept separate:
 * they may use hidden or non-filterable columns.
 */
export const restrictModel = (
  model: ResourceModel,
  access: Pick<ResolvedAccess, 'readableFields' | 'writableFields'>,
): ResourceModel => {
  const visible = new Set([...access.readableFields, ...model.primaryKey])
  const writable = new Set([...access.writableFields.create, ...access.writableFields.update])
  const keep = (name: string | undefined) => (name !== undefined && visible.has(name) ? name : undefined)
  const search = model.search?.filter((name) => visible.has(name))
  const searchMatch = model.searchMatch && Object.entries(model.searchMatch).filter(([name]) => visible.has(name))
  const { lookups: _lookups, readers: _readers, search: _search, searchMatch: _searchMatch, tenant: _tenant, tenantAcross: _tenantAcross, softDelete: _softDelete, owner: _owner, author: _author, position: _position, parents: _parents, parentNamedBy: _parentNamedBy, recordGrants, links: _links, events: _events, ...rest } = model
  const tenant = keep(model.tenant)
  const softDelete = keep(model.softDelete)
  const owner = keep(model.owner)
  const author = keep(model.author)
  const position = model.position && keep(model.position.field) && (model.position.within === undefined || keep(model.position.within)) ? model.position : undefined
  const parents = model.parents?.filter((parent) => visible.has(parent.field))
  const lookups = Object.entries(model.lookups ?? {}).filter(([name]) => visible.has(name))
  const readers = Object.entries(model.readers ?? {}).filter(([name, field]) => visible.has(name) && field.reader!.reads.every((read) => visible.has(read)))
  return {
    ...rest,
    fields: Object.fromEntries(
      Object.entries(model.fields)
        .filter(([name]) => visible.has(name))
        .map(([name, field]) => [name, { ...field, readOnly: !writable.has(name) }]),
    ),
    ...(lookups.length > 0 && { lookups: Object.fromEntries(lookups) }),
    ...(readers.length > 0 && { readers: Object.fromEntries(readers) }),
    ...(search?.length && { search }),
    ...(searchMatch?.length && { searchMatch: Object.fromEntries(searchMatch) }),
    ...(tenant && { tenant }),
    ...(tenant && model.tenantAcross && { tenantAcross: model.tenantAcross }),
    ...(softDelete && { softDelete }),
    ...(owner && { owner }),
    ...(author && { author }),
    ...(position && { position: { ...position } }),
    ...(recordGrants && (!recordGrants.parent || visible.has(recordGrants.parent)) && { recordGrants }),
    ...(parents?.length && { parents: parents.map((parent) => ({ ...parent })) }),
  }
}
