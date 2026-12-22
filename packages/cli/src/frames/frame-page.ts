/** What a frame's bundle built to: its script, a module, and its styles. */
export type BuiltFrame = { script: string; styles: string }

// Text inside an inline script or style element ends it at `</script` or `</style`, whatever the language around it says,
// and a script's `<!--` followed later by `<script` keeps the parser from ever ending it: each is written escaped, as
// the HTML standard advises: `<\/` and `\x3C!--`, which read the same in a string and in a regular expression of the
// script, one with the `u` or `v` flag included
const inline = (text: string, tag: 'script' | 'style') => {
  const closed = text.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`)
  return tag === 'script' ? closed.replace(/<!--/g, '\\x3C!--') : closed
}

/**
 * A frame's page: one self-contained HTML document holding its styles and its script inline, loading nothing from the
 * network. The host gives it its Content-Security-Policy when it draws it.
 */
export const framePage = (name: string, { script, styles }: BuiltFrame) =>
  [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${name}</title>`,
    ...(styles.trim() === '' ? [] : [`<style>${inline(styles, 'style')}</style>`]),
    '</head>',
    '<body>',
    `<script type="module">${inline(script, 'script')}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n')
