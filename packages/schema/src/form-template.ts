import { formNamePattern } from './form-address'
import type { BlockElementModel } from './model'

/** How many submissions one client may send a form per minute, unless the template says: as many as sign-in allows. */
export const defaultPerMinute = 5

/** The resource a form template's answers become a record of. */
export type FormTarget<Field extends string = string> = {
  /** The resource each submission creates a record of. */
  resource: string
  /** The fields to ask for, in order; every field the person filling it in may set when omitted. */
  fields?: readonly Field[]
  /** The fields to leave out of those, in place of naming each one asked for. */
  omit?: readonly Field[]
}

/** What `formTemplate(...)` takes. */
export type FormTemplateInput<Field extends string = string> = {
  /** Where the answers go: a new record of a resource. */
  target: FormTarget<Field>
  /**
   * Who fills it in. `public` is anyone, signed in or not, behind a rate limit and a bot check, with the fields the
   * `anonymous` role may create.
   */
  access: 'public'
  /** The page's heading; the view's singular name when omitted. */
  title?: string
  /**
   * How the form is laid out, in the blocks of `@protobase/layout`, each field a `FieldInput`. It asks for the fields
   * it places, so it stands in for the target's `fields` and `omit`. The fields one under another when omitted.
   */
  layout?: BlockElementModel
  /** What the page shows once the form is sent. */
  thanks: string
  /** How many submissions one client may send per minute; default 5. */
  perMinute?: number
}

/** A form template as plain data, as the server serves it from. */
export type FormTemplateModel = Omit<FormTemplateInput, 'perMinute' | 'target'> & {
  /** Its address in the app, `/-/forms/<name>`; unique across the app. */
  name: string
  /** The resource its answers become a record of, with the fields it asks for or leaves out. */
  target: {
    /** The resource each submission creates a record of. */
    resource: string
    /** The fields it asks for, in order. */
    fields?: string[]
    /** The fields it leaves out. */
    omit?: string[]
  }
  /** How many submissions one client may send per minute. */
  perMinute: number
}

/** A form template the config exports. */
export type FormTemplateDefinition = {
  /** What tells it from the config's other exports. */
  readonly kind: 'form_template'
  /** Its name, unique across the app. */
  readonly name: string
  /** What it declares, as plain data. */
  readonly model: FormTemplateModel
}

const repeatedIn = (names: readonly string[]) => names.find((name, index) => names.indexOf(name) !== index)

/**
 * A form people fill in at `/-/forms/<name>`, exported from the config like a resource: its answers create a record of
 * the `target` resource. The fields are drawn one under another, or as `layout` lays them out. Name the resource's type
 * to have its field names checked: `formTemplate<typeof contactRequests>('contact', {...})`. Throws on a name that does
 * not fit an address, an `access` other than `public`, no or repeated fields, a `layout` beside `fields` or `omit`, and an empty `title` or `thanks`.
 * See [Forms](docs/website/src/content/docs/reference/forms.mdx).
 */
export const formTemplate = <R extends {
  /** The resource's fields, as `resource(...)` declares them. */
  readonly $fields: unknown
} = {
  /** Any field names, for a template that names no resource type. */
  readonly $fields: Record<string, unknown>
}>(name: string, input: FormTemplateInput<keyof R['$fields'] & string>): FormTemplateDefinition => {
  const { target, access, title, layout, thanks, perMinute = defaultPerMinute } = input
  const { resource, fields, omit } = target
  const fail = (problem: string) => new Error(`Form template "${name}" ${problem}`)
  if (access !== 'public') throw fail(`has access "${access}"; a form of the config is "public", and one for people who sign in comes from a formSource`)
  if (!formNamePattern.test(name)) throw new Error(`A form template's name goes in its address, so it takes lowercase letters, digits, - and _, not "${name}"`)
  if (fields && omit) throw fail('names both the fields it asks for and those it omits; keep one')
  if (layout && (fields || omit)) throw fail('has a layout, which asks for the fields it places; leave out fields and omit')
  if (fields?.length === 0) throw fail('has no fields')
  const repeated = repeatedIn(fields ?? [])
  if (repeated !== undefined) throw fail(`lists the field "${repeated}" twice`)
  if (thanks.trim() === '') throw fail('needs a thanks text, shown once it is sent')
  if (title?.trim() === '') throw fail("has an empty title; leave it out for the view's name")
  if (!Number.isInteger(perMinute) || perMinute < 1) throw fail(`takes perMinute as a positive whole number, not ${perMinute}`)
  return {
    kind: 'form_template',
    name,
    model: {
      name,
      target: { resource, ...(fields && { fields: [...fields] }), ...(omit && { omit: [...omit] }) },
      access,
      ...(title !== undefined && { title }),
      ...(layout && { layout: structuredClone(layout) }),
      thanks,
      perMinute,
    },
  }
}

/** Whether a config export is a form template. */
export const isFormTemplate = (value: unknown): value is FormTemplateDefinition =>
  typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'form_template'
