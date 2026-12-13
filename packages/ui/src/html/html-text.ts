// A start or end tag (`<b>`, `<br/>`, `<a href="…">`, `</b>`), a comment or a doctype; an address in angle brackets,
// such as `<ann@example.com>`, is none
const tag = /<(?:\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?|!--[\s\S]*?--|!doctype[^>]*)>/i

/** Whether a value is HTML: it has a tag in it. A value without one is plain text, shown with its line breaks. */
export const hasTag = (value: string) => tag.test(value)

// What holds no text a reader sees
const hidden = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'TITLE', 'NOSCRIPT', 'HEAD'])
// What ends a line, which the text keeps as a space
const breaks = new Set(['BR', 'P', 'DIV', 'LI', 'TR', 'TD', 'TH', 'TABLE', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'PRE', 'CAPTION'])

const textOf = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node.nodeType !== Node.ELEMENT_NODE || hidden.has(node.nodeName)) return ''
  const inner = Array.from(node.childNodes, textOf).join('')
  return breaks.has(node.nodeName) ? ` ${inner} ` : inner
}

const longest = 200

/**
 * HTML as one line of plain text, as a list's cell shows it: its text without tags or what scripts and styles hold, at
 * most 200 characters. It is parsed into a document that runs nothing and loads nothing; plain text only has its
 * spaces joined.
 */
export const htmlExcerpt = (source: string) => {
  const text = (hasTag(source) ? textOf(new DOMParser().parseFromString(source, 'text/html').documentElement) : source).replace(/\s+/g, ' ').trim()
  return text.length > longest ? `${text.slice(0, longest - 1).trimEnd()}…` : text
}
