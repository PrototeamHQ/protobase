import type { ResourceModel } from '@protobase/schema'

// How a `Connect` and the page a site sends the person back to talk: the popup it opens goes by a name of its own, the
// address the site returns to holds the form's draft and a mark of the connection, and the page in the popup hands what
// the address holds to the page that opened it, on the app's own origin only.

/** The name a `Connect`'s popup goes by, so the page the site returns to in it knows it is that popup. */
export const connectWindowName = (name: string) => `protobase-connect-${name}`

/** The value of the mark a `Connect` puts in the address it asks the site to return to, under its own name. */
export const connectedMark = 'connected'

/** What the page in the popup hands to the page that opened it: the values of the address the site returned to. */
export type ConnectMessage = { protobase: 'connect'; name: string; values: Record<string, string> }

export const isConnectMessage = (data: unknown, name: string): data is ConnectMessage => {
  if (typeof data !== 'object' || data === null) return false
  const message = data as Partial<ConnectMessage>
  return message.protobase === 'connect' && message.name === name && typeof message.values === 'object' && message.values !== null && Object.values(message.values).every((value) => typeof value === 'string')
}

/**
 * The form's values as a create address's: each field's as text, a boolean as `true` or `false`, but empty ones, files
 * and other objects, and sensitive fields, such as a password, which never go into an address.
 */
export const draftValues = (model: ResourceModel, values: Readonly<Record<string, unknown>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values).flatMap(([name, value]): Array<[string, string]> => {
      const field = model.fields[name]
      if (!field || field.sensitive || value === null || value === undefined || value === '' || typeof value === 'object') return []
      return [[name, String(value)]]
    }),
  )

/** The address an answer's `url` names, when it is one a `Connect` opens: `https:`, or the app's own origin. */
export const connectUrl = (answer: unknown, origin: string): string | undefined => {
  const url = typeof answer === 'object' && answer !== null ? (answer as { url?: unknown }).url : undefined
  if (typeof url !== 'string') return
  try {
    const parsed = new URL(url, origin)
    return parsed.protocol === 'https:' || parsed.origin === origin ? parsed.href : undefined
  } catch (error) {
    if (error instanceof TypeError) return
    throw error
  }
}
