// What sanitised HTML keeps: formatting, links, lists, tables, images, line breaks and sections that open and close
// (`details`), as templates, signatures and reports use them. Everything else goes, its text kept, except the content of scripts, styles and the like, which goes with them.
// The reference's HTML section lists these; change both together.

/** The elements HTML keeps. */
export const htmlTags = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'code', 'col', 'colgroup', 'del', 'details', 'div', 'em',
  'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'li', 'ol', 'p', 'pre', 's', 'small', 'span',
  'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
]

/** The attributes HTML keeps, on any element that has them; `style` only with the properties below. */
export const htmlAttributes = [
  'align', 'alt', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'color', 'colspan', 'dir', 'face', 'height', 'href',
  'open', 'rowspan', 'size', 'src', 'style', 'title', 'valign', 'width',
]

/**
 * The style properties HTML keeps, each with a value of words, numbers, colours (`#hex`, `rgb()`, `hsl()`) and quoted
 * font names only: no `url()`, no other function, no escapes or comments. None of them moves an element out of its place.
 */
export const styleProperties = [
  'background-color', 'border', 'border-bottom', 'border-collapse', 'border-color', 'border-left', 'border-radius',
  'border-right', 'border-spacing', 'border-style', 'border-top', 'border-width', 'color', 'font', 'font-family',
  'font-size', 'font-style', 'font-weight', 'height', 'letter-spacing', 'line-height', 'margin', 'margin-bottom',
  'margin-left', 'margin-right', 'margin-top', 'max-width', 'min-width', 'padding', 'padding-bottom', 'padding-left',
  'padding-right', 'padding-top', 'text-align', 'text-decoration', 'text-transform', 'vertical-align', 'white-space',
  'width',
]

/**
 * The addresses a link or an image keeps: http(s), mailto and tel, or relative ones. It is DOMPurify's own test for an
 * address with fewer schemes; a value that is no address, such as a width, passes as well.
 */
export const allowedAddress = /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i
