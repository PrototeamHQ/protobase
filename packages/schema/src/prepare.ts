import type { Kysely } from 'kysely'
import type { AccessUser } from './access/types'
import type { RecordAddress } from './form-address'

/** The caller of a write `.prepare()` runs for, as the server resolved it. */
export type PrepareSession = {
  /** The user, with the roles they act with. */
  user: AccessUser
  /** The tenant the write works in, for a resource with `.tenant()`. */
  tenant?: string | number
  /** A visitor without a token, through a public form. */
  anonymous?: true
}

/** Takes an uploaded file out of the values of a write; see `takeFile` of {@link PrepareContext}. */
export type FileTaker = (
  /** What the upload answered with, as the write sent it. */
  value: unknown,
  at: {
    /** The name of the form it was uploaded to, as in its address. */
    form: string
    /** The JSON field it was sent in. */
    field: string
    /** Where inside that field, as keys. */
    path: readonly string[]
    /** The media types taken here, such as `image/*`; any when omitted. */
    accept?: readonly string[]
  },
) => Promise<string>

/** What `.prepare()` gets besides the values: the write it prepares, its caller and its transaction. */
export type PrepareContext<R> = {
  /** The write being prepared. */
  operation: 'create' | 'update'
  /** The user who writes, with the roles they act with. */
  user: AccessUser
  /** The caller's session as the server resolved it. */
  session: PrepareSession
  /** The tenant the write works in, for a resource with `.tenant()`. */
  tenant?: string | number
  /** The write's transaction: what the hook reads or writes here commits with the record, or not at all. */
  trx: Kysely<any>
  /**
   * The stored URI of a file the caller uploaded for a place inside a JSON field, such as a form's answer, to keep in a
   * file field. Throws a {@link FieldIssue} there for anything else, so a write names only files its own caller uploaded
   * for it. See [Forms](docs/website/src/content/docs/reference/forms.mdx).
   */
  takeFile: FileTaker
  /**
   * Whether the caller may read the record of `resource` at `key`, in the record API's text form, such as one the values
   * point at without a relation. False for a record or a resource that does not exist.
   */
  canRead: (record: RecordAddress) => Promise<boolean>
  /** Whether the config has a form template of this name, which opens at its address in place of any form kept in the database. */
  servesForm: (name: string) => boolean
  /** On update, the record as it is stored now. */
  before?: R
}

/**
 * Fills in or rewrites a create's or update's values before they are written, inside the write's transaction: it gets
 * the values as validated and returns the values to write. It throws a {@link FieldIssue} to refuse the write.
 */
export type Preparer<R> = (values: Partial<R>, context: PrepareContext<R>) => Partial<R> | Promise<Partial<R>>

const fieldIssue = Symbol.for('protobase.fieldIssue')

/** Thrown by `.prepare()` to refuse a write: it answers `422` with the field named, and with `path` the key inside a JSON field. */
export class FieldIssue extends Error {
  /** Recognizes field issues even when the project and server load separate copies of the schema package. */
  static [Symbol.hasInstance](value: unknown): boolean {
    return super[Symbol.hasInstance](value)
      || (this === FieldIssue && value instanceof Error && Object.hasOwn(value, fieldIssue))
  }

  constructor(
    /** The field it is about. */
    readonly field: string,
    /** What is wrong, for the user. */
    message: string,
    /** Where inside the field's JSON value it is, as keys and indexes. */
    readonly path?: readonly (string | number)[],
  ) {
    super(message)
    this.name = 'FieldIssue'
    Object.defineProperty(this, fieldIssue, { value: true })
  }
}
