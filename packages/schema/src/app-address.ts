import { formPath } from './form-address'
import { encodeKey } from './keys'
import type { AppAddress, CalendarView, FilterLayout, MapView, TimelineView } from './model'

/**
 * The words of the app's addresses. Only `appPath` and `readAppPath` write and read them, so the shape of an address
 * changes in this module alone.
 */
export const addressWords = {
  /** A named list of the resource (`.namedList(...)`), in place of its own list. */
  list: 'list',
  /** A list's filter (AIP-160), as the list API takes it. An empty `filter=` means no filter, in place of the view's default. */
  filter: 'filter',
  /** A list's order (AIP-132). */
  orderBy: 'order_by',
  /** The list display shown, when it is not the view's default. */
  display: 'display',
  /** Where a list's filters sit: `bar` (the default) or `panel`. */
  filterLayout: 'layout',
  /** Where a list's map display looks: `latitude,longitude,zoom`. */
  map: 'map',
  /** The month or week a list's calendar display shows: `month,YYYY-MM-DD` or `week,YYYY-MM-DD`. */
  calendar: 'calendar',
  /** The period a list's timeline display shows: `week,YYYY-MM-DD`, `month,YYYY-MM-DD` or `quarter,YYYY-MM-DD`. */
  timeline: 'timeline',
  /** The saved search a list was opened from, by its key. */
  savedSearch: 'saved_search',
  /** The second path segment that opens a resource's create form instead of a record. */
  create: 'new',
  /** A record's form, `edit=true`, on a view whose record page opens as a read view or locked. */
  edit: 'edit',
  /** A record page's open collapsed group, by title, once per group. */
  open: 'open',
  /** A record page's shown tab, by title. */
  tab: 'tab',
  /** A record's standard page, `standard=true`, on a view whose record page is another, such as a conversation. */
  standard: 'standard',
  /** A record page that joins the record's call, `call=join`, as a ring's Accept and a call mark's Join open it. */
  call: 'call',
  /** A record's earlier saved version shown read-only, by number, as a field type that keeps versions draws it. */
  version: 'version',
  /** The change a record's history opens at, by the transaction that made it. */
  change: 'change',
  /** The run a workflow's page shows on its graph, by its key. */
  run: 'run',
  /** The panel a focus page opens with, by a name its surface knows. */
  panel: 'panel',
  /** The related record whose file a focus page's surface shows (`ShownFile`), by its key. */
  item: 'item',
  /** A record's file field opened in the viewer for its media type, by field name. */
  file: 'file',
  /** A record's document opened in the viewer for its media type, by document name. */
  document: 'document',
  /** The message whose thread a conversation page opens beside it, by its key. */
  thread: 'thread',
} as const

const listWords = ['list', 'display', 'filter', 'orderBy', 'filterLayout', 'savedSearch'] as const

// Five decimals of a degree are about a metre; two of a zoom are less than a pixel's difference.
const mapText = (view: MapView) => `${view.latitude.toFixed(5)},${view.longitude.toFixed(5)},${view.zoom.toFixed(2)}`

const inRange = (value: number, limit: number, low = -limit) => Number.isFinite(value) && value >= low && value <= limit

// A map view as `mapText` writes it, or none for anything else
const readMap = (text: string | null): MapView | undefined => {
  const parts = text?.split(',')
  if (parts?.length !== 3 || parts.some((part) => part.trim() === '')) return undefined
  const [latitude, longitude, zoom] = parts.map(Number) as [number, number, number]
  return inRange(latitude, 90) && inRange(longitude, 180) && inRange(zoom, 22, 0) ? { latitude, longitude, zoom } : undefined
}

const periodText = (view: CalendarView | TimelineView) => `${view.scale},${view.day}`

// A real day as `YYYY-MM-DD`: one whose parts come back from `Date.UTC`, so 2026-02-30 is none
const isDay = (text: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

// A period of one of `scales` as `periodText` writes it, or none for anything else
const readPeriod = <S extends string>(text: string | null, scales: readonly S[]): { scale: S; day: string } | undefined => {
  const parts = text?.split(',')
  if (parts?.length !== 2) return undefined
  const [scale, day] = parts as [S, string]
  return scales.includes(scale) && isDay(day) ? { scale, day } : undefined
}

const listQuery = (address: Extract<AppAddress, { kind: 'list' }>) => {
  const query = new URLSearchParams()
  for (const name of listWords) {
    const value = address[name]
    if (value === undefined || (value === '' && name !== 'filter')) continue
    query.set(addressWords[name], value)
  }
  if (address.map) query.set(addressWords.map, mapText(address.map))
  if (address.calendar) query.set(addressWords.calendar, periodText(address.calendar))
  if (address.timeline) query.set(addressWords.timeline, periodText(address.timeline))
  const text = query.toString()
  return text ? `?${text}` : ''
}

const recordQuery = (address: Extract<AppAddress, { kind: 'record' }>) => {
  const query = new URLSearchParams()
  if (address.edit) query.set(addressWords.edit, 'true')
  for (const title of address.open ?? []) query.append(addressWords.open, title)
  if (address.tab) query.set(addressWords.tab, address.tab)
  if (address.standard) query.set(addressWords.standard, 'true')
  if (address.call) query.set(addressWords.call, address.call)
  if (address.version !== undefined) query.set(addressWords.version, String(address.version))
  if (address.change) query.set(addressWords.change, address.change)
  if (address.run) query.set(addressWords.run, address.run)
  if (address.panel) query.set(addressWords.panel, address.panel)
  if (address.item) query.set(addressWords.item, address.item)
  if (address.file) query.set(addressWords.file, address.file)
  if (address.document) query.set(addressWords.document, address.document)
  if (address.thread) query.set(addressWords.thread, address.thread)
  for (const [name, value] of Object.entries(address.params ?? {})) if (value !== '') query.set(name, value)
  const text = query.toString()
  return text ? `?${text}` : ''
}

/** The words a record's address holds of its own, which no parameter of the page may take. */
export const recordWords: ReadonlySet<string> = new Set(Object.values(addressWords))

/** The page that holds the signed-in person's own account, which every app has, its own or the standard one. */
export const accountPageName = 'account'

/** The first segment of the app's own pages, such as its sign-in and account pages: no page or resource is named it. */
export const ownPagesSegment = '-'

/** Whether `path`, below the base path, is one of the app's own pages, under `/-/`. */
export const isOwnPagePath = (path: string) => path === `/${ownPagesSegment}` || path.startsWith(`/${ownPagesSegment}/`)

/**
 * Where the account page sits, under `/-/` beside the app's own pages: a page name starts with a letter, and a resource
 * would need a table named `-`. Its tabs sit below it, `/-/account/preferences`.
 */
export const accountPath = `/${ownPagesSegment}/account`

/** The path of `address` below `basePath` (such as `/admin`), every name and key encoded the one way the app reads them. */
export const appPath = (address: AppAddress, basePath = ''): string => {
  switch (address.kind) {
    case 'home':
      return `${basePath}/`
    case 'page':
      return `${basePath}${address.page === accountPageName ? accountPath : `/${encodeURIComponent(address.page)}`}${address.tab ? `/${encodeURIComponent(address.tab)}` : ''}${valuesQuery(address.params)}`
    case 'form':
      return `${basePath}${formPath({ ...(address.form !== undefined && { name: address.form }), ...(address.about && { about: address.about }), ...(address.submission !== undefined && { submission: address.submission }) })}`
    case 'create':
      return `${basePath}/${encodeURIComponent(address.resource)}/${addressWords.create}${address.step ? `/${encodeURIComponent(address.step)}` : ''}${valuesQuery(address.values)}`
    case 'record':
      return `${basePath}/${encodeURIComponent(address.resource)}/${encodeURIComponent(encodeKey(address.key))}${recordQuery(address)}`
    case 'list':
      return `${basePath}/${encodeURIComponent(address.resource)}${listQuery(address)}`
  }
}

const decodeSegments = (pathname: string) => {
  try {
    return pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch (error) {
    if (error instanceof URIError) return undefined
    throw error
  }
}

// A create form's values, by field name, or a page's parameters, as the query.
const valuesQuery = (values: Readonly<Record<string, string>> = {}) => {
  const text = new URLSearchParams(Object.entries(values).filter(([, value]) => value !== '')).toString()
  return text ? `?${text}` : ''
}

// A version's number: a whole number from 1, or none for anything else
const readVersion = (text: string | null) => (text !== null && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : undefined)

// A transaction's number, or none for anything else
const readChange = (text: string | null) => (text !== null && /^[1-9]\d{0,17}$/.test(text) ? text : undefined)

const filterLayout = (value: string | null): FilterLayout | undefined => (value === 'bar' || value === 'panel' ? value : undefined)

/**
 * The address `pathAndQuery` (below the base path) shows, or `undefined` for anything else: the root, the app's own
 * pages under `/-/`, or a path that is not one. A first segment in `pages` is a composed page, and a second one its
 * tab; otherwise it is a resource.
 */
export const readAppPath = (pathAndQuery: string, pages: ReadonlySet<string>): AppAddress | undefined => {
  const url = new URL(pathAndQuery, 'http://app')
  const segments = decodeSegments(url.pathname)
  if (!segments || segments.length === 0 || segments.length > 3) return undefined
  const [first, second, third] = segments as [string, string | undefined, string | undefined]
  // Only a create form takes a third segment: the step of its page's `<Steps>`
  if (third !== undefined && (second !== addressWords.create || pages.has(first))) return undefined
  if (first === ownPagesSegment) return undefined
  if (pages.has(first)) {
    // A page's query is its parameters alone, whatever their names, as its own SelectInputs name them
    const params = Object.fromEntries([...url.searchParams].filter(([, value]) => value !== ''))
    return { kind: 'page', page: first, ...(second !== undefined && { tab: second }), ...(Object.keys(params).length > 0 && { params }) }
  }
  if (second === addressWords.create) {
    const values = Object.fromEntries([...url.searchParams].filter(([, value]) => value !== ''))
    return { kind: 'create', resource: first, ...(Object.keys(values).length > 0 && { values }), ...(third !== undefined && { step: third }) }
  }
  if (second !== undefined) {
    const open = [...new Set(url.searchParams.getAll(addressWords.open).filter((title) => title !== ''))]
    const tab = url.searchParams.get(addressWords.tab) || undefined
    const standard = url.searchParams.get(addressWords.standard) === 'true'
    const call = url.searchParams.get(addressWords.call) === 'join'
    const version = readVersion(url.searchParams.get(addressWords.version))
    const change = readChange(url.searchParams.get(addressWords.change))
    const run = url.searchParams.get(addressWords.run) || undefined
    const panel = url.searchParams.get(addressWords.panel) || undefined
    const item = url.searchParams.get(addressWords.item) || undefined
    const file = url.searchParams.get(addressWords.file) || undefined
    const document = url.searchParams.get(addressWords.document) || undefined
    const thread = url.searchParams.get(addressWords.thread) || undefined
    // Any other parameter is the page's own, such as the tab of a strip the view names a parameter for
    const params = Object.fromEntries([...url.searchParams].filter(([name, value]) => !recordWords.has(name) && value !== ''))
    return {
      kind: 'record',
      resource: first,
      key: second,
      ...(url.searchParams.get(addressWords.edit) === 'true' && { edit: true }),
      ...(open.length > 0 && { open }),
      ...(tab && { tab }),
      ...(standard && { standard }),
      ...(call && { call: 'join' as const }),
      ...(version !== undefined && { version }),
      ...(change && { change }),
      ...(run && { run }),
      ...(panel && { panel }),
      ...(item && { item }),
      ...(file && { file }),
      ...(document && { document }),
      ...(thread && { thread }),
      ...(Object.keys(params).length > 0 && { params }),
    }
  }
  const params = url.searchParams
  const list = params.get(addressWords.list) || undefined
  const display = params.get(addressWords.display) || undefined
  const filter = params.get(addressWords.filter) ?? undefined
  const orderBy = params.get(addressWords.orderBy) || undefined
  const layout = filterLayout(params.get(addressWords.filterLayout))
  const map = readMap(params.get(addressWords.map))
  const calendar = readPeriod(params.get(addressWords.calendar), ['month', 'week'] as const)
  const timeline = readPeriod(params.get(addressWords.timeline), ['week', 'month', 'quarter'] as const)
  const savedSearch = params.get(addressWords.savedSearch) || undefined
  return {
    kind: 'list',
    resource: first,
    ...(list && { list }),
    ...(display && { display }),
    ...(filter !== undefined && { filter }),
    ...(orderBy && { orderBy }),
    ...(layout && { filterLayout: layout }),
    ...(map && { map }),
    ...(calendar && { calendar }),
    ...(timeline && { timeline }),
    ...(savedSearch && { savedSearch }),
  }
}
