/** The cookie cookieconsent keeps the browser's choice in, which holds its consent id. */
export const bannerCookie = 'cc_cookie'

// The cookie's value as cookieconsent writes it, JSON escaped for a URL; anything else a browser sends, such as a value
// another script wrote, is no choice of the banner's
const readValue = (raw: string): unknown => {
  try {
    return JSON.parse(decodeURIComponent(raw))
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof URIError) return undefined
    throw error
  }
}

/** The consent id of the banner's cookie in a `Cookie` header, when it has one that reads as cookieconsent writes it. */
export const bannerConsentId = (cookieHeader: string | undefined): string | undefined => {
  const raw = cookieHeader
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${bannerCookie}=`))
    ?.slice(bannerCookie.length + 1)
  if (!raw) return
  const parsed = readValue(raw)
  const id = typeof parsed === 'object' && parsed !== null ? (parsed as { consentId?: unknown }).consentId : undefined
  return typeof id === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(id) ? id : undefined
}
