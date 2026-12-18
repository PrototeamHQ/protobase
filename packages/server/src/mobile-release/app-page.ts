// The start of an app page the native side can name the API origin in: `<!doctype html>`, an optional `<html>` start
// tag and the `<head>` start tag, with only whitespace between them and plain attributes (a name, optionally `=` and a
// quoted or bare value), all in any case. The meta goes right after the head's start tag: inside the page's own head,
// keeping its attributes, and before anything the page holds, so no comment or other content can hide it. The app's
// native side (PageApiOrigin on iOS, ApiOriginMeta on Android) matches the same pattern.
const space = '[ \\t\\n\\f\\r]'
const attribute = `${space}+[^ \\t\\n\\f\\r"'<>/=]+(?:${space}*=${space}*(?:"[^"]*"|'[^']*'|[^ \\t\\n\\f\\r"'=<>\`]+))?`
const pageStart = new RegExp(`^<!doctype html>${space}*(?:<html(?:${attribute})*${space}*>${space}*)?<head(?:${attribute})*${space}*>`, 'i')

/**
 * Where in the app's page `page` the native side adds the API origin: the byte offset right after its `<head>` start
 * tag, or `undefined` for a page that does not start as the pattern above says, which the app can name no API origin
 * in safely. Read over the bytes, one character per byte, as the native side reads them.
 */
export const apiOriginMetaOffset = (page: Uint8Array) => {
  const match = pageStart.exec(Buffer.from(page.buffer, page.byteOffset, page.byteLength).toString('latin1'))
  return match ? match[0].length : undefined
}

/** Why the app could not name its API origin in `page`, or `undefined` when it can (see apiOriginMetaOffset). */
export const appPageProblem = (page: Uint8Array) =>
  apiOriginMetaOffset(page) === undefined ? 'the app\'s index.html does not start with <!doctype html>, an optional <html> and its <head> tag, with only whitespace between them, where the app names its API origin' : undefined
