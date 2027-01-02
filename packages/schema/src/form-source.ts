import type { Kysely } from 'kysely'
import type { RecordAddress } from './form-address'
import type { BlockElementModel, ResourceModel, ViewModel } from './model'

/** Who fills in a form: anyone, behind a rate limit and a bot check, or people who sign in. */
export type FormAccess = 'public' | 'signed_in'

/** The records that tell what a filled-in form is about, where the app keeps them. */
export type FormLinks = {
  /** The resource of the links. */
  resource: string
  /** The key of each link, by the record it names, as `<resource>/<key>`. */
  keys: Record<string, string>
}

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
  /** How the page lays the questions out, in the blocks of `@protobase/layout`, each a `FieldInput`; one under another when omitted. */
  layout?: BlockElementModel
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
    /** The field that says whether it was sent, which lets people save the form unfinished and go on with it later. Without it they cannot. */
    status?: {
      /** The field's name. */
      field: string
      /** Its value on a form saved unfinished. */
      draft: string
      /** Its value on a form that was sent. */
      sent: string
    }
  }
  /** Of the filled-in form asked for, the records it is about, which its record need not tell who reads it. Needed with `creates.about`. */
  about?: RecordAddress[]
  /** The records that tell what it is about, where the app keeps them, so its page names a record only to who may read its link. */
  links?: FormLinks
  /** Where the file answers of a form that asks for any are, as its JSON field holds no link to them. Who may not read them cannot finish it later. */
  files?: {
    /** The resource whose records hold them. */
    resource: string
    /** Its file field. */
    field: string
    /** The key of each file's record, by question; none before it is filled in. */
    keys: Record<string, string>
  }
}

/** The form an address asks for. */
export type FormAsked = {
  /** The name in the address, `/-/forms/<name>`. */
  name: string
  /** The version the answers were given to; the one to fill in now when omitted. */
  version?: string
  /** The key of a filled-in form to go on with, in the version it was begun in; none when it is no such form. */
  submission?: string
  /** The resource of the record it is opened about; none when the form is about no record of it. */
  about?: string
}

/** Which forms the page that lists them asks for. */
export type FormsAsked = {
  /** The organization of whoever asks. */
  tenant?: string | number
  /** The resource of the record they are filled in about. */
  about?: string
  /** That record's key. */
  key?: string
  /** The id of whoever asks, whose unfinished forms are listed too. */
  user?: string
}

/** A form on the page that lists them. */
export type ListedForm = {
  /** Its name, `/-/forms/<name>`. */
  name: string
  /** Its heading. */
  title: string
  /** Who fills it in, as its `SourcedForm` says. */
  access: FormAccess
  /** The resource it makes a record of. One for people who sign in is listed for those who may create it. */
  creates: string
  /** One the person saved unfinished, to go on with. */
  draft?: {
    /** The key of the record it was saved as. */
    key: string
    /** When it was last saved, in ISO 8601. */
    savedAt: string
    /** The records it is about. It is listed for someone who may read them all, as it opens for nobody else. */
    about?: RecordAddress[]
    /** The records that tell what it is about, as its `SourcedForm` has them. The list for a record has it only for who may read its link. */
    links?: FormLinks
    /** The field of its record that holds its answers. It is listed for someone who may read and change it, as it opens for nobody else. */
    answers?: string
    /** The field of its record that says whether it was sent, which its person has to read too. */
    status?: string
    /** The file field its files are in, of which resource, which its person has to read too. */
    files?: {
      /** The resource's name. */
      resource: string
      /** Its file field. */
      field: string
    }
  }
}

/** A file a record of the app holds. */
export type HeldFile = {
  /** The resource of the record. */
  resource: string
  /** The record's key, as in its address. */
  key: string
  /** The file field that holds it. */
  field: string
  /** The file as the field stores it. */
  uri: string
}

/** What a {@link FormSource} makes its forms with. */
export type FormTools = {
  /**
   * A link to a file for whoever gets the form, such as a PDF a `Link` of its `layout` opens. It works for a day, as long
   * as the record holds the file. `undefined` for a file of a storage provider the app does not have.
   */
  fileUrl: (file: HeldFile) => Promise<string | undefined>
}

/** What `formSource(...)` takes. */
export type FormSourceInput = {
  /** The resources whose records its forms are about, each with its one primary key field, which the app checks as it starts. */
  about?: Readonly<Record<string, string>>
  /** The form at a name, read from the app's database; `undefined` when there is none. */
  find: (db: Kysely<any>, asked: FormAsked, tools: FormTools) => Promise<SourcedForm | undefined>
  /** That its `find` takes `submission`, and gives the form only for one filled in at that name. Without it, none is opened again, changed or finished later. */
  reopens?: true
  /** The forms to fill in, for the page that lists them: those about records of `about`, or those about none, and the unfinished ones of `user`. */
  list?: (db: Kysely<any>, asked: FormsAsked) => Promise<ListedForm[]>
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
