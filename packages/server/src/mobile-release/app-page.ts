const doctype = '<!doctype html>'

/**
 * Fails unless the app's page `page` starts with `<!doctype html>` (any case), right after which the app's native side
 * adds the API origin as the page loads: there no page content, such as a comment, can hide it. Read over the bytes,
 * as the native side reads them, so a byte order mark or anything else in front fails too.
 */
export const checkAppPage = (page: Uint8Array) => {
  const start = String.fromCharCode(...page.subarray(0, doctype.length))
  if (start.toLowerCase() !== doctype) throw new Error('The shell\'s index.html does not start with <!doctype html>, after which the app names the API origin')
}
