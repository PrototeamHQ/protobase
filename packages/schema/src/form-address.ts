/** The path of the public forms, below the app's base path: a form is at `/-/forms/<name>`. */
export const formRoute = '/-/forms'

/** What a form's name may hold, since it is its address: lowercase letters, digits, `-` and `_`. */
export const formNamePattern = /^[a-z0-9][a-z0-9_-]*$/

/** Where a form is: its name and, for one in steps, the step shown. */
export type FormAddress = {
  /** The form's name, as `formTemplate(...)` gives it. */
  name: string
  /** The step shown, of a form whose layout is in steps; the first one when omitted. */
  step?: string
}

/** The query parameter that holds a form's step. */
const stepParam = 'step'

/** The path below the base path of the form at `address`. */
export const formPath = ({ name, step }: FormAddress) => `${formRoute}/${name}${step === undefined ? '' : `?${new URLSearchParams({ [stepParam]: step })}`}`

/** The form the path below the base path shows, with its query; `undefined` for any other path. */
export const readFormAddress = (path: string): FormAddress | undefined => {
  const [route = '', query = ''] = path.split('?', 2)
  if (!route.startsWith(`${formRoute}/`)) return undefined
  const name = route.slice(formRoute.length + 1)
  const step = new URLSearchParams(query).get(stepParam)
  return formNamePattern.test(name) ? { name, ...(step !== null && step !== '' && { step }) } : undefined
}
