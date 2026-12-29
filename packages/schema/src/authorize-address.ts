/**
 * The path of the page where the person a device belongs to authorizes it, such as a chatbot their provider connects.
 * The link's secret follows in the fragment, which no server, log or `Referer` sees.
 */
export const authorizeRoute = '/-/authorize'

/** The link to authorize a device with, on the app at `base`, its origin and base path. */
export const authorizeLink = (base: string, secret: string) => `${base}${authorizeRoute}#${secret}`
