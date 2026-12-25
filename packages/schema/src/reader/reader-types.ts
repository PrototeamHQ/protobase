import type { Kysely } from 'kysely'
import type { AnyField, Field } from '../field'
import type { FieldRefs, FieldsInput, Ref } from '../refs'

/** Who reads the records a reader field is worked out for. */
export type ReaderCaller = {
  /** The caller's user id, as `.owner()` and `.author()` fields hold it; empty for a request without a token. */
  id: string
  /** The roles they act with. */
  roles: readonly string[]
  /** The organization the request works in, with organizations on. */
  organization?: string | number
  /** Set for a request without a token. */
  anonymous?: true
}

/** What a reader field's `compute` gets beside the records. */
export type ReaderContext = {
  /** Who reads them. */
  caller: ReaderCaller
  /** The app's database, with no access rules or organization scope: the function keeps to the caller itself. */
  db: Kysely<any>
  /**
   * Names by user id for members of the caller's organization. With organizations off, callers in the app's people
   * audience can look up names within that audience. Visitors and client sessions have no access to the app directory.
   */
  memberNames(ids: readonly string[]): Promise<Record<string, string>>
}

/**
 * Works out a reader field for one page of records, once per read: one value per record, in their order, as JSON can
 * hold it; `undefined` is empty. Each record holds the fields `reads` names, and the others the read asked for.
 */
export type ReaderCompute<V = unknown> = (records: readonly Record<string, unknown>[], context: ReaderContext) => Promise<readonly (V | undefined)[]> | readonly (V | undefined)[]

/** A reader field as a resource's `.reader()` takes it. */
export type ReaderSpec<F extends FieldsInput, T extends AnyField> = {
  /** The field it is shown as, such as `f.text()`: its type, label and formats. */
  field: T
  /** The record's own fields it reads, which every read that asks for it reads too. */
  reads: (r: FieldRefs<F>) => readonly Ref[]
  /** Works out its value for a page of records. */
  compute: ReaderCompute<T extends Field<infer V> ? NonNullable<V> : unknown>
}

/** A reader field's code, which the resource keeps beside its model. */
export type ReaderDefinition = {
  /** The record's own fields it reads, by name. */
  reads: readonly string[]
  /** Works out its value for a page of records. */
  compute: ReaderCompute
}
