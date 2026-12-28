/** People's own status, turned on with `status: {}` in `protobase.config.ts`; it needs the app's sign-in. */
export type StatusOptions = {
  /** The schema of the statuses table; default `status`. */
  schema?: string
}

const namePattern = /^[a-z_][a-z0-9_]*$/
// Postgres keeps the first 63 bytes of a name.
const maxNameBytes = 63

/** The statuses table's names, checked: a bad schema name is an error naming the option. */
export const statusNames = (options: StatusOptions = {}) => {
  const schema = options.schema ?? 'status'
  if (typeof schema !== 'string' || !namePattern.test(schema) || Buffer.byteLength(schema) > maxNameBytes) {
    throw new Error(`status schema is not a valid name: use lowercase letters, digits and "_", at most ${maxNameBytes} characters`)
  }
  return { schema, table: 'statuses' }
}

export type StatusNames = ReturnType<typeof statusNames>

/** The options, checked as `status` takes them. */
export const checkStatusOptions = (options: StatusOptions) => {
  const unknown = Object.keys(options).find((key) => key !== 'schema')
  if (unknown !== undefined) throw new Error(`status takes no option "${unknown}": only schema`)
  statusNames(options)
  return options
}

/** Status needs the app's sign-in to resolve its audience. */
export const checkStatusAuth = (auth: object | undefined) => {
  if (!auth) throw new Error("status: {} needs the app's own sign-in (auth)")
}
