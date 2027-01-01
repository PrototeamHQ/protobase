import type { Kysely } from 'kysely'
import type { ResourceModel, ViewModel } from './model'

/** Who fills in a form: anyone, behind a rate limit and a bot check, or people who sign in. */
export type FormAccess = 'public' | 'signed_in'

/** A form a {@link FormSource} found, as the app serves it. */
export type SourcedForm = {
  /** The page's heading. */
  title: string
  /** What the page shows once the form is sent. */
  thanks: string
  /**
   * Who fills it in. `public` lets anyone make the record it creates, as the form's own rule, with no grant to the
   * `anonymous` role. `signed_in` is for people who may create that record, sent as them.
   */
  access: FormAccess
  /** How many submissions one client may send a `public` form per minute; default 5. */
  perMinute?: number
  /** The organization it is of, whose record it makes. People of another do not find it. */
  tenant?: string | number
  /** Which version of the form this is, which comes back with the answers, so they are checked against what was asked. */
  version?: string
  /** The questions, in order: fields of `resource`. */
  questions: string[]
  /** The questions as the fields of a resource, which need not be one of the app's. */
  resource: ResourceModel
  /** How the questions are shown: their labels, help and hints. */
  view: ViewModel
  /** The record one filled-in form makes, through that resource's own create and its checks. */
  creates: {
    /** The resource it makes a record of. */
    resource: string
    /** The record's values beside the answers. */
    values: Record<string, unknown>
    /** The JSON field that takes the answers, by question. A problem at a path inside it shows at its question. */
    answers: string
    /** The JSON field that takes the records it is filled in about, a list of `{ resource, key }`. Without it the form is about none. */
    about?: string
  }
}

/** The form an address asks for. */
export type FormAsked = {
  /** The name in the address, `/-/forms/<name>`. */
  name: string
  /** The version the answers were given to; the one to fill in now when omitted. */
  version?: string
  /** The resource of the record it is opened about; none when the form is about no record of it. */
  about?: string
}

/** Which forms the page that lists them asks for. */
export type FormsAsked = {
  /** The organization of whoever asks. */
  tenant?: string | number
  /** The resource of the record they are filled in about. */
  about?: string
}

/** A form on the page that lists them. */
export type ListedForm = {
  /** Its name, `/-/forms/<name>`. */
  name: string
  /** Its heading. */
  title: string
  /** The resource it makes a record of, which whoever sees it here may create. */
  creates: string
}

/** What `formSource(...)` takes. */
export type FormSourceInput = {
  /** The resources whose records its forms are about, each with its one primary key field, which the app checks as it starts. */
  about?: Readonly<Record<string, string>>
  /** The form at a name, read from the app's database; `undefined` when there is none. */
  find: (db: Kysely<any>, asked: FormAsked) => Promise<SourcedForm | undefined>
  /** The forms to fill in, for the page that lists them: those about records of `about`, or those about none. */
  list?: (db: Kysely<any>, asked: FormsAsked) => Promise<ListedForm[]>
  /** Those of `asked` that open one of its forms, in one query; asked of `find` one by one when omitted. */
  opens?: (db: Kysely<any>, asked: readonly FormAsked[]) => Promise<readonly FormAsked[]>
}

/** Where the app finds forms its config does not declare. */
export type FormSource = FormSourceInput & {
  /** What tells it from the config's other exports. */
  readonly kind: 'form_source'
}

/**
 * Serves forms that live in the database at `/-/forms/<name>`, beside the config's `formTemplate(...)`s, exported from
 * the config like a resource. It is asked for each name no template of the config has.
 * See [Forms](docs/website/src/content/docs/reference/forms.mdx).
 */
export const formSource = (input: FormSourceInput): FormSource => ({ kind: 'form_source', ...input })

/** Whether a config export is a form source. */
export const isFormSource = (value: unknown): value is FormSource =>
  typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'form_source'
