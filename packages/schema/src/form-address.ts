/** The path of the public forms, below the app's base path: a form is at `/-/forms/<name>`. */
export const formRoute = '/-/forms'

/** What a form's name may hold, since it is its address: lowercase letters, digits, `-` and `_`. */
export const formNamePattern = /^[a-z0-9][a-z0-9_-]*$/

/** Where a form is: its name and, for one in steps, the step shown; without a name, the page that lists the forms to fill in. */
export type FormAddress = {
  /** The form's name, as `formTemplate(...)` gives it; every form the reader may fill in when omitted. */
  name?: string
  /** The step shown, of a form whose layout is in steps; the first one when omitted. */
  step?: string
  /** The record the form is filled in about, such as the job an inspection was done on. */
  about?: RecordAddress
  /** The key of a filled-in form it opens again, such as one saved unfinished. */
  submission?: string
}

/** A record by its resource and its key, in the record API's text form. */
export type RecordAddress = {
  /** The resource it is a record of. */
  resource: string
  /** Its key. */
  key: string
}

/** The query parameter that holds a form's step. */
const stepParam = 'step'
/** The query parameter that holds the record a form is about, as `<resource>/<key>`. */
const aboutParam = 'about'
/** The query parameter that holds the key of a filled-in form. */
const submissionParam = 'submission'

/** `record` as one text, `<resource>/<key>`. */
export const recordText = ({ resource, key }: RecordAddress) => `${resource}/${key}`

/** The record `text` names; `undefined` for any other text. */
export const readRecordText = (text: string): RecordAddress | undefined => {
  const slash = text.indexOf('/')
  return slash > 0 && slash < text.length - 1 ? { resource: text.slice(0, slash), key: text.slice(slash + 1) } : undefined
}

/** The path below the base path of the form at `address`. */
export const formPath = ({ name, step, about, submission }: FormAddress) => {
  const query = new URLSearchParams({ ...(about && { [aboutParam]: recordText(about) }), ...(submission !== undefined && { [submissionParam]: submission }), ...(step !== undefined && { [stepParam]: step }) })
  return `${formRoute}${name === undefined ? '' : `/${name}`}${query.size > 0 ? `?${query}` : ''}`
}

/** A form's address as it was read. */
export type ReadFormAddress = FormAddress & {
  /** It names a record the form is about in a way no record is named, as a broken link does, so the form is not to be filled in from it. */
  brokenAbout?: true
}

/** The form the path below the base path shows, with its query; `undefined` for any other path. */
export const readFormAddress = (path: string): ReadFormAddress | undefined => {
  const mark = path.indexOf('?')
  const route = mark < 0 ? path : path.slice(0, mark)
  if (route !== formRoute && !route.startsWith(`${formRoute}/`)) return undefined
  const name = route === formRoute ? undefined : route.slice(formRoute.length + 1)
  if (name !== undefined && !formNamePattern.test(name)) return undefined
  const query = new URLSearchParams(mark < 0 ? '' : path.slice(mark + 1))
  const step = query.get(stepParam)
  const named = query.get(aboutParam)
  const about = readRecordText(named ?? '')
  const submission = query.get(submissionParam)
  return { ...(name !== undefined && { name }), ...(step && { step }), ...(about && { about }), ...(named !== null && !about && { brokenAbout: true }), ...(submission && { submission }) }
}
