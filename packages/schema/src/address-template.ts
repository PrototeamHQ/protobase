import type { AppAddress } from './model'
import { fillPlaceholders, recordValueAt, templatePlaceholders, wholePlaceholder } from './template-path'

/** How a filler reads the value at a path, such as `recordValueAt` on one record, or a layout's stack of records. */
export type PathLookup = (path: string) => unknown

const names = templatePlaceholders

/** The path a link's address takes its resource from, when its `resource` is only `{{path}}`, as `'{{name}}'`. */
export const resourceField = (to: AppAddress) => (to.kind === 'page' || to.kind === 'form' || to.kind === 'home' ? undefined : wholePlaceholder(to.resource))

/** The path a list address takes its whole filter from, when its `filter` is only `{{path}}`, as `'{{lever_filter}}'`: the record holds the filter's text. */
export const filterField = (to: AppAddress) => (to.kind === 'list' && to.filter !== undefined ? wholePlaceholder(to.filter) : undefined)

// The parts of an address a `{{path}}` may stand in: a page's tab and parameters, a form's name and filled-in form, the resource, the record key, tab, run, panel, item, thread and parameters, the list's filter and order, a create form's values.
const templated = (to: AppAddress): string[] => {
  if (to.kind === 'page') return [...(to.tab === undefined ? [] : [to.tab]), ...Object.values(to.params ?? {})]
  if (to.kind === 'form') return [to.form, to.about?.key, to.submission].filter((part) => part !== undefined)
  if (to.kind === 'home') return []
  const resource = resourceField(to) === undefined ? [] : [to.resource]
  if (to.kind === 'record') return [...resource, ...(Array.isArray(to.key) ? to.key : [to.key]).filter((part): part is string => typeof part === 'string'), ...[to.tab, to.run, to.panel, to.item, to.thread].filter((part) => part !== undefined), ...Object.values(to.params ?? {})]
  if (to.kind === 'list') return [...resource, ...[to.filter, to.orderBy].filter((part): part is string => part !== undefined)]
  return [...resource, ...Object.values(to.values ?? {})]
}

/** The paths whose values a link's address takes from the record, from its `{{path}}` placeholders. */
export const addressPlaceholders = (to: AppAddress) => [...new Set(templated(to).flatMap(names))]

/** The paths a text, such as an href or a label, takes from the record, from its `{{path}}` placeholders. */
export const textPlaceholders = (text: string) => [...new Set(names(text))]

/** The paths an href takes from the record, from its `{{path}}` placeholders. */
export const hrefPlaceholders = textPlaceholders

/** `text` with every `{{path}}` replaced by `value(path)`, such as a button's label by the row's values as shown. */
export const fillText = fillPlaceholders

/** A value as a placeholder writes it: a missing one empty. */
export const valueText = (value: unknown) => (value === null || value === undefined ? '' : String(value))

const fill = (text: string, lookup: PathLookup) => fillText(text, (path) => valueText(lookup(path)))

const filterPlaceholder = /(["'])\{\{\s*([^{}]*?)\s*\}\}\1|\{\{\s*([^{}]*?)\s*\}\}/g

// A bare placeholder that is a comparison's value, as a typed layout writes `f.title.eq(data.title)`, or a function's
// argument after the first, as in `in(title, {{title}})`: one bare word, such
// as a number, a key or true, as it is; text that would break into more, such as a name with a space, quoted, so it
// stays one value. Any other bare placeholder, a whole filter or a duration, goes in as it is.
const comparedValue = (value: unknown) => (typeof value === 'string' && value !== '' && !/^[\w.:+-]+$/.test(value) ? JSON.stringify(value) : valueText(value))

const afterComparison = /(?:[=<>:,]|!=)\s*$/

/**
 * `filter` with every `{{path}}` replaced by its value. A quoted `'{{path}}'` takes the value as a string, its
 * backslashes and quotes escaped, so any text stays one value; Handlebars escapes for HTML instead, where this lands in
 * a filter or condition. A bare `{{path}}` that is a comparison's value, as a typed layout writes `f.title.eq(data.title)`,
 * takes one bare word as it is, such as a number or a key, and text with spaces or quotes quoted; any other bare one,
 * such as a whole filter or a duration, goes in as it is.
 */
export const fillFilter = (filter: string, lookup: PathLookup) =>
  filter.replace(filterPlaceholder, (_, quote: string | undefined, quoted: string | undefined, bare: string | undefined, at: number) => {
    if (quote) return `${quote}${valueText(lookup(quoted!)).replace(/\\/g, '\\\\').replaceAll(quote, `\\${quote}`)}${quote}`
    const value = lookup(bare!)
    return afterComparison.test(filter.slice(0, at)) ? comparedValue(value) : valueText(value)
  })

/**
 * `to` with every `{{path}}` in its page parameters, form, resource, key, tab, run, panel, item, thread, filter, order or values replaced by the value
 * `lookup` gives; a missing value becomes empty, and one quoted in a filter is escaped.
 */
export const fillAddressFrom = (to: AppAddress, lookup: PathLookup): AppAddress => {
  if (to.kind === 'page') return { ...to, ...(to.tab !== undefined && { tab: fill(to.tab, lookup) }), ...(to.params && { params: Object.fromEntries(Object.entries(to.params).map(([name, value]) => [name, fill(value, lookup)])) }) }
  if (to.kind === 'form') return { ...to, ...(to.form !== undefined && { form: fill(to.form, lookup) }), ...(to.about && { about: { ...to.about, key: fill(to.about.key, lookup) } }), ...(to.submission !== undefined && { submission: fill(to.submission, lookup) }) }
  if (to.kind === 'home') return to
  const resource = resourceField(to) === undefined ? to.resource : fill(to.resource, lookup)
  if (to.kind === 'record') {
    const part = (value: string | number) => (typeof value === 'string' ? fill(value, lookup) : value)
    return {
      ...to,
      resource,
      key: Array.isArray(to.key) ? to.key.map(part) : part(to.key as string | number),
      ...(to.tab !== undefined && { tab: fill(to.tab, lookup) }),
      ...(to.run !== undefined && { run: fill(to.run, lookup) }),
      ...(to.panel !== undefined && { panel: fill(to.panel, lookup) }),
      ...(to.item !== undefined && { item: fill(to.item, lookup) }),
      ...(to.thread !== undefined && { thread: fill(to.thread, lookup) }),
      ...(to.params && { params: Object.fromEntries(Object.entries(to.params).map(([name, value]) => [name, fill(value, lookup)])) }),
    }
  }
  if (to.kind === 'create') return { ...to, resource, ...(to.values && { values: Object.fromEntries(Object.entries(to.values).map(([name, value]) => [name, fill(value, lookup)])) }) }
  return { ...to, resource, ...(to.filter !== undefined && { filter: fillFilter(to.filter, lookup) }), ...(to.orderBy !== undefined && { orderBy: fill(to.orderBy, lookup) }) }
}

/** `to` with every `{{path}}` replaced by the record's value at that path. */
export const fillAddress = (to: AppAddress, record: Record<string, unknown> = {}): AppAddress => fillAddressFrom(to, (path) => recordValueAt(record, path))

/** The paths a list address's filter takes outside quotes, whose values go into the filter as they are, such as `{{task_id}}` in `task_id = {{task_id}}`. */
export const bareFilterFields = (to: AppAddress) =>
  to.kind === 'list' && to.filter !== undefined ? [...new Set([...to.filter.matchAll(filterPlaceholder)].flatMap((match) => (match[3] === undefined ? [] : [match[3]])))] : []

const quotedLiteral = /(["'])(?:\\[\s\S]|(?!\1)[^\\])*\1/g

const wholeQuoted = /^(["'])\{\{\s*[^{}]*?\s*\}\}\1$/

/**
 * The paths a filter takes inside a longer quoted value, such as `{{name}}` in `title = 'abc{{name}}'`; only a quoted
 * value that is the placeholder alone is escaped when filled, so these are refused.
 */
export const embeddedFilterFields = (filter: string) => [...new Set([...filter.matchAll(quotedLiteral)].flatMap(([literal]) => (wholeQuoted.test(literal) ? [] : names(literal))))]

/**
 * Whether an href leaves the app: it starts with a scheme (`https:`, `mailto:`) or `//`. A path inside the app is an
 * address, given as `to`, so that it is written one way everywhere.
 */
export const leavesApp = (href: string) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)

/** Why an href cannot be a link's `href`: it points inside the app, which takes an address in `to`. */
export const appHrefError = (href: string) =>
  leavesApp(href) ? undefined : `href "${href}" points inside the app; give the link \`to\` instead, an address such as { kind: 'record', resource: 'orders', key: '{{order_id}}' }`

/** Whether an href is a path on the app's own origin, such as `/start`, which the server serves outside the app's routes. */
export const ownOriginPath = (href: string) => href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/\\')

/**
 * Why an href cannot be a `Link`'s `href`: it is neither a URL that leaves the app, a path on the app's own origin, nor
 * a lone `{{path}}`, a URL a record or an answer holds.
 * A path one of the app's routes holds goes in `to`, which the server checks as it starts, knowing the routes.
 */
export const linkHrefError = (href: string) => {
  // Without its scheme, as `//cdn.example/x`, a Link shows the address as text, as it does any other origin's path
  if (/^[/\\][/\\]/.test(href)) return `href "${href}" names another site without its scheme, which a link shows as text; write it whole, such as https:${href.replace(/^[/\\]+/, '//')}`
  return leavesApp(href) || ownOriginPath(href) || hrefField(href) !== undefined ? undefined : `href "${href}" is neither a URL nor a path on the app's own origin such as /start; give a page of the app as \`to\`, an address such as { kind: 'record', resource: 'orders', key: '{{order_id}}' }`
}

/** The path an action's href is made of alone, `{{field}}`: the record's value is the whole URL, as it is stored. */
export const hrefField = wholePlaceholder

/** What a link action's label writes for the host its target opens. */
export const hostPlaceholder = '{{host}}'

/**
 * Why a link action cannot be built: an `href` that points inside the app (one that is a single `{{field}}`, the URL the
 * record holds, is fine), or `{{host}}` in the label of a link that goes `to` an address in the app, which has no host.
 */
export const linkActionError = (label: string, run: { to: AppAddress } | { href: string }) => {
  if ('href' in run) return hrefField(run.href) ? undefined : appHrefError(run.href)
  return label.includes(hostPlaceholder) ? `the label names ${hostPlaceholder}, which only a link with an href has` : undefined
}
