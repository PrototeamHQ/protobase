/** The cookie cookieconsent keeps the browser's choice in, which holds its consent id. */
export const bannerCookie = 'cc_cookie'

/** The consent id of the banner's cookie in a `Cookie` header, when it has one that reads as cookieconsent writes it. */
export const bannerConsentId = (cookieHeader: string | undefined): string | undefined => {
  const raw = cookieHeader
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${bannerCookie}=`))
    ?.slice(bannerCookie.length + 1)
  if (!raw) return
  const parsed = JSON.parse(decodeURIComponent(raw)) as unknown
  const id = typeof parsed === 'object' && parsed !== null ? (parsed as { consentId?: unknown }).consentId : undefined
  return typeof id === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(id) ? id : undefined
}
