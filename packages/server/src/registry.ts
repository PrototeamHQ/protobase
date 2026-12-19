import { keyTypes, type KeyType, type FieldModel, type ReaderDefinition, type ResourceModel } from '@protobase/schema'
import type { BuiltInReader } from './readers/built-in-readers'
import type { ResourceSource } from './resource-source'

export type EtagSource = { field: FieldModel; kind: 'version' | 'timestamp' }

export type Entry = {
  name: string
  source: ResourceSource
  model: ResourceModel
  keyTypes: KeyType[]
  /** The type of the user ids its `.owner()` field holds: the field's own, or the key type of the record it points at. */
  ownerType?: KeyType
  /** The type of the user ids its `.author()` field holds, as `ownerType` for the owner. */
  authorType?: KeyType
  /** A database-managed `version` or `updated_at` column, when the table has one; otherwise ETags hash the row. */
  etag?: EtagSource
  /** The code of its reader fields, its own and those the framework adds, by name. */
  readers: Record<string, ReaderDefinition>
  /** The reader fields the framework adds, which no access rule of the resource names: read by whoever reads what they read. */
  addedReaders: string[]
}

export type Registry = {
  entries: Entry[]
  find: (name: string) => Entry | undefined
}


const etagSource = (model: ResourceModel): EtagSource | undefined => {
  const named = model.etagFrom === undefined ? undefined : model.fields[model.etagFrom]
  if (named?.nullable || named?.sensitive) throw new Error(`Resource "${model.name}": etagFrom names "${named.name}", which is ${named.sensitive ? 'sensitive' : 'optional'}: an ETag needs a value every record has and every reader may see moved`)
  if (named) return { field: named, kind: named.type === 'timestamp' ? 'timestamp' : 'version' }
  const fields = Object.values(model.fields).filter((field) => field.readOnly)
  const version = fields.find((field) => field.column === 'version' && (field.type === 'integer' || field.type === 'bigint'))
  if (version) return { field: version, kind: 'version' }
  const updated = fields.find((field) => field.column === 'updated_at' && field.type === 'timestamp')
  return updated && { field: updated, kind: 'timestamp' }
}

const isKeyType = (type: FieldModel['type']): type is KeyType => type === 'text' || type === 'integer' || type === 'bigint' || type === 'uuid'

const userIdType = (model: ResourceModel, name: string | undefined, resolve: (name: string) => ResourceModel | undefined): KeyType | undefined => {
  const field = name === undefined ? undefined : model.fields[name]
  if (!field) return undefined
  if (isKeyType(field.type)) return field.type
  const target = field.type === 'relation' && field.relation ? resolve(field.relation.resource) : undefined
  return target && keyTypes(target, resolve)[0]
}

// A check name two resources declare, which an error naming it could not tell apart
const repeatedCheck = (entries: Entry[]) => {
  const seen = new Map<string, string>()
  for (const { name: resource, model } of entries) {
    for (const name of Object.keys(model.checks ?? {})) {
      const first = seen.get(name)
      if (first !== undefined) return { name, first, second: resource }
      seen.set(name, resource)
    }
  }
  return undefined
}

// The resource's reader fields with those the framework adds, and the code of each; a name taken twice is refused.
const withReaders = (source: ResourceSource, model: ResourceModel, added: Record<string, BuiltInReader> = {}) => {
  const own = source.readerDefinitions?.() ?? {}
  const missing = Object.keys(model.readers ?? {}).find((name) => !Object.hasOwn(own, name))
  if (missing !== undefined) throw new Error(`Resource "${model.name}": reader field "${missing}" has no code: build the resource with resource(), which keeps it`)
  const taken = Object.keys(added).find((name) => Object.hasOwn(model.fields, name) || Object.hasOwn(model.lookups ?? {}, name) || Object.hasOwn(own, name))
  if (taken !== undefined) throw new Error(`Resource "${model.name}" has a field named "${taken}", the name of a reader field the framework or a server plugin adds; rename one of them`)
  const readers = { ...model.readers, ...Object.fromEntries(Object.entries(added).map(([name, reader]) => [name, reader.model])) }
  const definitions = { ...own, ...Object.fromEntries(Object.entries(added).map(([name, reader]) => [name, reader.definition])) }
  return { model: Object.keys(readers).length > 0 ? { ...model, readers } : model, readers: definitions, addedReaders: Object.keys(added) }
}

/** The resources' entries, checked; `readers` holds the reader fields the framework adds, by resource (see `builtInReaders`). */
export const buildRegistry = (resources: ResourceSource[], readers: Record<string, Record<string, BuiltInReader>> = {}): Registry => {
  const built = resources.map((source) => {
    const model = source.toModel()
    return { source, ...withReaders(source, model, readers[model.name]) }
  })
  const models = new Map(built.map(({ model }) => [model.name, model]))
  const entries = built.map(({ source, model, readers: definitions, addedReaders }): Entry => {
    if (/[/:?#]/.test(model.name)) throw new Error(`Resource name "${model.name}" cannot be used in a URL path`)
    if (Object.hasOwn(model.fields, 'etag')) throw new Error(`Resource "${model.name}" has a field named "etag", which the API uses for the record version`)
    const types = keyTypes(model, (name) => models.get(name))
    if (types.length !== model.primaryKey.length) {
      throw new Error(`Not implemented: resource "${model.name}" has a primary key field that points at a composite-key resource; the server maps one key part per key field`)
    }
    const etag = etagSource(model)
    const owner = userIdType(model, model.owner, (name) => models.get(name))
    const author = userIdType(model, model.author, (name) => models.get(name))
    return {
      name: model.name,
      source,
      model,
      keyTypes: types,
      ...(owner && { ownerType: owner }),
      ...(author && { authorType: author }),
      ...(etag && { etag }),
      readers: definitions,
      addedReaders,
    }
  })
  const byName = new Map(entries.map((entry) => [entry.name, entry]))
  if (byName.size !== entries.length) throw new Error('Resource names must be unique')
  const twice = repeatedCheck(entries)
  if (twice) throw new Error(`Check "${twice.name}" is declared by both ${twice.first} and ${twice.second}: a check's name says which one refused a write, so it is declared once`)
  return { entries, find: (name) => byName.get(name) }
}
