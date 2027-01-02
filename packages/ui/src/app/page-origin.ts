import type { Crumb } from '../app-shell'
import { breadcrumbFor, type BreadcrumbInput } from './breadcrumb-for'

/**
 * The trail to the page a history entry was opened from, which its last crumb names and links to as it was left, and who
 * it was made for, as it holds record titles and filters.
 */
export type PageOrigin = { reader: string; trail: Crumb[] }

/** The page shown, for the entries opened from it: who reads it, when known, and what `trailTo` gives for it. */
export type TrailFromHere = { reader: string | undefined; trail: Crumb[] | undefined }

/**
 * Who a trail is made for: the cache's owner (`cacheOwner`), in one organization where the app has them. Undefined while
 * the organization is not known, which shows and stores no trail.
 */
export const originReader = (owner: string, organization: { id: string | undefined } | 'none' | 'unknown') => {
  if (organization === 'unknown') return
  return organization === 'none' ? owner : `${owner}/organization:${organization.id ?? ''}`
}

/** The stored trail, for the reader it was made for only. */
export const originFor = (origin: PageOrigin | undefined, reader: string | undefined) => (origin && origin.reader === reader ? origin.trail : undefined)

/**
 * The most crumbs an origin keeps, the nearest ones, so records opened one from another do not fill the top bar: five
 * with the crumb of the record itself, which a page without a heading adds.
 */
const kept = 4

const pathOf = (url: string) => new URL(url, 'http://local').pathname

/**
 * The trail that leads back to the page shown, for a page opened from it: a record's starts at the page it was opened
 * from itself, its `origin`. The create form and an address that shows nothing have none: a page opened from there leads
 * back to where they were opened from.
 */
export const trailTo = ({ accountPage, singular, ...input }: BreadcrumbInput & { accountPage?: string; singular?: string }): Crumb[] | undefined => {
  if (accountPage) return [{ label: accountPage }]
  if (!input.page && (!input.address || input.address.kind === 'page' || input.address.kind === 'create')) return
  // A record's own trail may leave its name to its heading; from another page the trail has to name it. One left before
  // its title loaded is named by what it is, such as "Job", as its key may be unreadable and nothing would end loading.
  const recordTitle = input.recordTitle ?? (input.recordLoading ? singular : undefined)
  return breadcrumbFor({ ...input, recordTitle, headingless: true, recordLoading: false })
}

export type OpenedFrom = {
  /** The URL of the page a link was followed on, with its filters and parameters. */
  url: string
  /** That page, when the app's shell shows it. */
  here: TrailFromHere | undefined
  /** Where that page was opened from itself. */
  origin: PageOrigin | undefined
}

/**
 * The origin of the entry that opens `to`. An entry that is replaced, a page without a trail and another address of the
 * same page, such as a tab of it, keep the origin they have, unless it is another reader's. Going to a page the trail
 * already passes cuts the trail before it, so that page leads back to where it was first opened from and never, in a
 * circle, to itself.
 */
export const originOf = (to: string, replace: boolean, { url, here, origin }: OpenedFrom): PageOrigin | undefined => {
  const reader = here ? here.reader : origin?.reader
  if (reader === undefined) return
  const last = here?.trail?.at(-1)
  const keeps = replace || pathOf(url) === pathOf(to) || typeof last !== 'object'
  const whole = (keeps ? originFor(origin, reader) : [...here!.trail!.slice(0, -1), { ...last, href: url }]) ?? []
  const passed = whole.findIndex((crumb) => typeof crumb === 'object' && crumb.href !== undefined && pathOf(crumb.href) === pathOf(to))
  const trail = (passed === -1 ? whole : whole.slice(0, passed)).slice(-kept)
  // A sidebar group alone is no page to go back to
  return typeof trail.at(-1) === 'object' ? { reader, trail } : undefined
}
