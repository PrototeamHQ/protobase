import type { Crumb } from '../app-shell'
import { breadcrumbFor, type BreadcrumbInput } from './breadcrumb-for'

/** The trail to the page a history entry was opened from, which its last crumb names and links to as it was left. */
export type PageOrigin = Crumb[]

const pathOf = (url: string) => new URL(url, 'http://local').pathname

/**
 * The trail that leads back to the page shown, for a page opened from it. The create form and an address that shows
 * nothing have none: a page opened from there leads back to where they were opened from.
 */
export const trailTo = ({ accountPage, ...input }: BreadcrumbInput & { accountPage?: string }): PageOrigin | undefined => {
  if (accountPage) return [{ label: accountPage }]
  if (!input.page && (!input.address || input.address.kind === 'page' || input.address.kind === 'create')) return
  // A record's own trail may leave its name to its heading; from another page the trail has to name it. The title is
  // not loading there either, as nothing would end that.
  return breadcrumbFor({ ...input, headingless: true, recordLoading: false })
}

export type OpenedFrom = {
  /** The URL of the page a link was followed on, with its filters and parameters. */
  url: string
  /** What `trailTo` gave for that page. */
  trail: PageOrigin | undefined
  /** Where that page was opened from itself. */
  origin: PageOrigin | undefined
}

/**
 * The origin of the entry that opens `to`. An entry that is replaced, a page without a trail and another address of the
 * same page, such as a tab of it, keep the origin they have; no page is its own origin.
 */
export const originOf = (to: string, replace: boolean, { url, trail, origin }: OpenedFrom): PageOrigin | undefined => {
  const last = trail?.at(-1)
  const keeps = replace || pathOf(url) === pathOf(to) || typeof last !== 'object'
  const next = keeps ? origin : [...trail!.slice(0, -1), { ...last, href: url }]
  const from = next?.at(-1)
  return typeof from === 'object' && from.href !== undefined && pathOf(from.href) !== pathOf(to) ? next : undefined
}
