import { apiOriginMeta, socketOriginMeta } from '@protobase/schema/internal'

/**
 * The origin the page's `<meta name="<meta>">` tags name: `undefined` without one. Anything but one tag holding exactly
 * an http or https origin, such as `https://shop.example.com`, is an error.
 */
export const metaOriginOf = (meta: string, contents: string[]) => {
  if (contents.length === 0) return undefined
  if (contents.length > 1) throw new Error(`The page has ${contents.length} ${meta} meta tags; it may have one`)
  const value = contents[0]!
  const url = URL.canParse(value) ? new URL(value) : undefined
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== value) {
    throw new Error(`The page's ${meta} meta tag holds "${value}", which is not an http or https origin such as https://shop.example.com`)
  }
  return value
}

/** The API origin of the page's `<meta name="protobase-api-origin">` (see `metaOriginOf`). */
export const apiOriginOf = (contents: string[]) => metaOriginOf(apiOriginMeta, contents)

const pageMetaOrigin = (meta: string) => metaOriginOf(meta, [...document.querySelectorAll<HTMLMetaElement>(`meta[name="${meta}"]`)].map((tag) => tag.content))

/** The API origin this page names in its `<meta name="protobase-api-origin">`. */
export const pageApiOrigin = () => pageMetaOrigin(apiOriginMeta)

/** The origin this page's sockets connect to, as its `<meta name="protobase-socket-origin">` names it (see `socketOriginMeta`). */
export const pageSocketOrigin = () => pageMetaOrigin(socketOriginMeta)
