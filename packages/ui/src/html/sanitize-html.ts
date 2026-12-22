import DOMPurify from 'dompurify'
import { allowedAddress, htmlAttributes, htmlTags } from './html-allowlist'
import { safeStyle } from './safe-style'

// The browser drops these from an address, so ` data:` is still one
const ignoredByBrowsers = /[\s\u0000-\u001f]/g

/**
 * A sanitiser of HTML for a window, with hooks of its own so the markdown's shared one stays as it is: it keeps only
 * the allowlist's elements, attributes, style properties and addresses, drops `data:` addresses, which DOMPurify keeps
 * on images, and opens links in a new tab without handing them the page.
 */
const htmlPurifier = (window: Window & typeof globalThis) => {
  const purifier = DOMPurify(window)
  purifier.addHook('uponSanitizeAttribute', (_node, event) => {
    if (event.attrName === 'style') {
      event.attrValue = safeStyle(event.attrValue)
      event.keepAttr = event.attrValue !== ''
      return
    }
    if ((event.attrName === 'href' || event.attrName === 'src') && /^data:/i.test(event.attrValue.replace(ignoredByBrowsers, ''))) event.keepAttr = false
  })
  purifier.addHook('afterSanitizeAttributes', (node) => {
    // Markdown's task list boxes, the only input it keeps: a box that shows, never one to fill in
    if (node.nodeName === 'INPUT') {
      node.setAttribute('type', 'checkbox')
      node.setAttribute('disabled', '')
      return
    }
    if (node.nodeName !== 'A' || !node.hasAttribute('href')) return
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer nofollow')
  })
  return purifier
}

let purifier: ReturnType<typeof htmlPurifier> | undefined

/** HTML with only what the allowlist keeps (`html-allowlist.ts`), ready to put on the page. */
export const sanitizeHtml = (source: string) => {
  purifier ??= htmlPurifier(window)
  return purifier.sanitize(source, { ALLOWED_TAGS: htmlTags, ALLOWED_ATTR: htmlAttributes, ALLOWED_URI_REGEXP: allowedAddress, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false })
}

// What markdown makes besides what HTML keeps: its task list boxes, a numbered list's first number and lazy images
const markdownTags = [...htmlTags, 'input']
const markdownAttributes = [...htmlAttributes, 'checked', 'start', 'loading']

/**
 * Markdown rendered as HTML (`markdownHtml`), with the HTML written in it, sanitised as an HTML field's (`sanitizeHtml`)
 * and keeping markdown's own task list boxes and list numbers. `inLink`, for markdown shown inside a link such as a
 * card, drops links and images, keeping a link's text.
 */
export const sanitizeMarkdownHtml = (source: string, { inLink = false }: { inLink?: boolean } = {}) => {
  purifier ??= htmlPurifier(window)
  return purifier.sanitize(source, { ALLOWED_TAGS: markdownTags, ALLOWED_ATTR: markdownAttributes, ALLOWED_URI_REGEXP: allowedAddress, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, ...(inLink && { FORBID_TAGS: ['a', 'img'] }) })
}
