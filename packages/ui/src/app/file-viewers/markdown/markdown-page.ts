import { sanitizeMarkdownHtml } from '../../../html/sanitize-html'
import { markdownHtml } from '../../../markdown/markdown-html'

// Readable text in the frame, which takes none of the app's styles.
const style = `<style>
body { font: 15px/1.6 system-ui, sans-serif; max-width: 48rem; margin: 0 auto; padding: 1.5rem 1rem; color: #1f2328; }
img { max-width: 100%; }
pre { overflow-x: auto; padding: 0.75rem; background: #f6f8fa; border-radius: 6px; }
code { font-family: ui-monospace, monospace; font-size: 0.9em; }
table { border-collapse: collapse; }
th, td { border: 1px solid #d0d7de; padding: 0.25rem 0.5rem; }
@media (prefers-color-scheme: dark) { body { color: #e6edf3; background: #0d1117; } pre { background: #161b22; } }
</style>`

/**
 * A Markdown file as a page for the sandboxed frame, as a Markdown field renders: GitHub's flavour, line breaks kept and
 * the HTML in it sanitised as an HTML field's. Its relative links and images are left for the frame to resolve to the
 * files beside it.
 */
export const markdownPage = (source: string) => `<!doctype html><html><head><meta charset="utf-8">${style}</head><body>${sanitizeMarkdownHtml(markdownHtml(source))}</body></html>`
