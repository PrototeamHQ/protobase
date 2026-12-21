import { accountPageName, accountPath } from '@protobase/schema'
import { ownOriginPath } from '@protobase/schema/internal'

// A `Link`'s `href` leaves the app or loads a path the server serves outside it, such as `/start`. As the server starts,
// knowing the app's routes, it refuses a path one of them holds, which goes in `to` so the router opens it, and a
// scheme other than the web's and mail's unless the app declares it, such as `editor` for an editor's install links.

/** The schemes every link may use, besides those the app declares. */
const webSchemes: ReadonlySet<string> = new Set(['http', 'https', 'mailto', 'tel'])

/** Schemes no app may declare: they run code or read local data in the page, or are the web's own. */
const refusedSchemes: ReadonlySet<string> = new Set([...webSchemes, 'javascript', 'vbscript', 'data', 'blob', 'file', 'about', 'filesystem'])

const schemeOf = (href: string) => /^([a-z][a-z0-9+.-]*):/i.exec(href)?.[1]?.toLowerCase()

/** What is wrong with the app's declared link schemes, such as `editor`. */
export const linkSchemeProblems = (schemes: readonly string[]): string[] =>
  schemes.flatMap((scheme) => {
    if (!/^[a-z][a-z0-9+.-]*$/.test(scheme)) return [`"${scheme}" is no scheme: write its name alone in lower case, such as "editor" for editor:// links`]
    return refusedSchemes.has(scheme) ? [`"${scheme}" cannot be declared: ${webSchemes.has(scheme) ? 'every link may use it already' : 'it would run code or read local data in the page'}`] : []
  })

type LinkHrefInput = {
  /** The first parts of the paths the app's routes hold: its pages' and resources' names. */
  routes: ReadonlySet<string>
  /** The schemes the app declares. */
  schemes: readonly string[]
}

// Every Link's href in a part of the config, at any depth
const hrefs = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(hrefs)
  if (typeof value !== 'object' || value === null) return []
  const node = value as { type?: unknown; custom?: unknown; props?: { href?: unknown } }
  const own = node.type === 'Link' && !node.custom && typeof node.props?.href === 'string' ? [node.props.href] : []
  return [...own, ...Object.values(value).flatMap(hrefs)]
}

// The address of the account page or its tab an href names, as `to` writes it
const accountAddress = (href: string) => {
  const path = href.split(/[?#]/)[0]!
  if (path !== accountPath && !path.startsWith(`${accountPath}/`)) return
  const tab = path.slice(accountPath.length + 1)
  return `{ kind: 'page', page: '${accountPageName}'${tab ? `, tab: '${tab}'` : ''} }`
}

/** What is wrong with one href: a path an app route holds, or a scheme the app does not declare. */
const hrefProblem = (href: string, { routes, schemes }: LinkHrefInput): string | undefined => {
  if (ownOriginPath(href)) {
    const first = href.slice(1).split(/[/?#]/)[0] ?? ''
    // Of the app's own pages under `/-/` only the account page has an address; the others, such as a form's, are served
    const routed = first === '' || routes.has(first) || accountAddress(href) !== undefined
    if (!routed) return
    const address = href.split(/[?#]/)[0] === '/' ? "{ kind: 'home' }, the page the reader opens first" : accountAddress(href)
    return `href "${href}" is a page of the app; give it as \`to\`, an address${address ? `, such as ${address}` : ''}, so the app opens it without loading the page again`
  }
  const scheme = schemeOf(href)
  if (scheme === undefined || webSchemes.has(scheme) || schemes.includes(scheme)) return
  return `href "${href}" uses the scheme "${scheme}:", which the app does not declare; add it to \`linkSchemes\` to open that app from a link`
}

/** Throws naming each part whose links point where they cannot, and each declared scheme that cannot be one. */
export const checkLinkHrefs = (parts: ReadonlyArray<{ at: string; config: unknown }>, input: LinkHrefInput) => {
  const problems = [
    ...linkSchemeProblems(input.schemes).map((problem) => `linkSchemes: ${problem}`),
    ...parts.flatMap(({ at, config }) => [...new Set(hrefs(config))].flatMap((href) => {
      const problem = hrefProblem(href, input)
      return problem ? [`${at}: ${problem}`] : []
    })),
  ]
  if (problems.length > 0) throw new Error(`The links do not fit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
