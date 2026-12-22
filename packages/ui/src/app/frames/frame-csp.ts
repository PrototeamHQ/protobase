/**
 * A frame page's Content-Security-Policy: only its own inline scripts run, by their hashes, so no script it adds later
 * or inline handler does; styles, images and fonts come only from the page itself and `data:` or `blob:` URLs; it
 * connects to nothing but the sockets of its declared functions, and fetches, frames and submits nothing else.
 */
export const frameCsp = ({ scripts, sockets }: { scripts: readonly string[]; sockets: readonly string[] }) =>
  [
    "default-src 'none'",
    scripts.length > 0 ? `script-src ${scripts.map((hash) => `'sha256-${hash}'`).join(' ')}` : "script-src 'none'",
    "style-src 'unsafe-inline' data:",
    'img-src data: blob:',
    'media-src data: blob:',
    'font-src data:',
    `connect-src ${sockets.length > 0 ? sockets.join(' ') : "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')

const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/** The page with `csp` as the first element of its head, before any of its scripts or styles. */
export const withCsp = (html: string, csp: string) => {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">`
  const head = /<head(\s[^>]*)?>/i.exec(html)
  if (!head) throw new Error('A frame page has no <head>: build it with protobase build')
  const at = head.index + head[0].length
  return `${html.slice(0, at)}${meta}${html.slice(at)}`
}
