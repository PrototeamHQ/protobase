import { fallbackItemName, fitsFallback } from './custom-fallback'
import { markFieldRefs } from './field-ref'
import { tabAddressProblem } from './tab-address'
import { actions as viewActions } from './view-actions'
import type { ActionModel, BlockElementModel, BlocksSectionModel, CardPhotosModel, ChartGranularity, ChartRange, RecordChartRange, RecordTrendModel, CommentsSectionModel, ComposerSectionModel, CustomFallbackItemModel, GroupItemModel, HelpWhen, HistorySectionModel, JsonValue, LayoutItemModel, RecordWhen, RelatedModel, SectionPresentation, ShowWhen, TabItemModel, ThreadSectionModel } from './model'
import type { Ref } from './refs'
import { customComponent, type ComponentRef, type ViewProps } from './view-displays'

/** The actions a record page's block tree may have of its own: links, and flows of dialogs, calls and a go step. */
export type BlockActions = {
  /** A link to an address in the app or a page outside it, as a view's `a.link`. */
  link: typeof viewActions.link
  /** A flow of dialogs, API calls and a go step, as a view's `a.flow`. */
  flow: typeof viewActions.flow
}

const blockActions: BlockActions = { link: viewActions.link, flow: viewActions.flow }

/**
 * The items of a record page, for a view's `.layout((r) => [...])`, exported as `l`. See
 * [The record page](docs/website/src/content/docs/reference/ui-config.mdx#the-record-page).
 *
 * @example
 * ```ts
 * view<typeof repairs>('repairs').layout((r) => [
 *   l.section('Repair', [r.bike, r.problem, r.status]),
 *   l.sidebar([r.booked_on, r.estimate]),
 *   l.related('Parts used', { resource: 'repair_parts', field: 'repair_id' }),
 * ])
 * ```
 *
 * Every item shows on both the form and the read view unless its `when` says `editing` (the form and the create form)
 * or `reading` (the read view and the locked form). See
 * [Form and read view](docs/website/src/content/docs/reference/ui-config.mdx#form-and-read-view).
 */
export const layout = {
  /**
   * A titled group of fields in the main column, editable where the user may write; `help` is a line under the title,
   * shown only while the record is edited with `helpWhen: 'editing'` (the view's `.helpWhen(...)` when omitted).
   * `presentation: 'facts'` shows the read view's fields as a row of key facts, as a listing on a real estate site does:
   * each value under its field's `.icon(...)`, or under its label without one, leaving out the empty ones. See
   * [Key facts](docs/website/src/content/docs/reference/ui-config.mdx#key-facts).
   */
  section: (title: string, fields: Ref[], o: { help?: string; helpWhen?: HelpWhen; presentation?: SectionPresentation; when?: RecordWhen } = {}): LayoutItemModel => ({
    kind: 'section',
    title,
    fields: fields.map((ref) => ref.name),
    ...(o.help !== undefined && { help: o.help }),
    ...(o.helpWhen !== undefined && { helpWhen: o.helpWhen }),
    ...(o.presentation !== undefined && { presentation: o.presentation }),
    ...(o.when !== undefined && { when: o.when }),
  }),
  /**
   * The record's photos as tiles in the main column, one large and the next four smaller, the last saying how many more
   * there are, each opening a lightbox that steps through them all: first `image`, a file field of the record, then the
   * `image` of the records of `photos.resource` whose relation `photos.field` points at the record, in `photos.sort`
   * order, as a cards display's `photos` names them. In the lightbox, a user who may read a photo's record opens its
   * details. Throws without `image` or `photos`. See
   * [Galleries](docs/website/src/content/docs/reference/ui-config.mdx#galleries).
   */
  gallery: (title: string, o: { image?: Ref; photos?: CardPhotosModel; when?: ShowWhen }): LayoutItemModel => {
    if (!o.image && !o.photos) throw new Error(`l.gallery "${title}" needs an image field, photos or both`)
    return {
      kind: 'gallery',
      title,
      ...(o.image && { image: o.image.name }),
      ...(o.photos && { photos: { ...o.photos } }),
      ...(o.when !== undefined && { when: o.when }),
    }
  },
  /** A read-only summary card of fields beside the main column. */
  sidebar: (fields: Ref[], o: { when?: RecordWhen } = {}): LayoutItemModel => ({
    kind: 'sidebar',
    fields: fields.map((ref) => ref.name),
    ...(o.when !== undefined && { when: o.when }),
  }),
  /**
   * A heading over sections and related tables in the main column; `collapsed: true` keeps it closed until the person
   * opens it, or a link to the record does (the address names the open groups by title). `help` is a line under the
   * heading; `count: true` shows how many records its related tables hold together. Throws on any other item, and on
   * `count` without a related table. See [Groups](docs/website/src/content/docs/reference/ui-config.mdx#groups).
   */
  group: (title: string, items: LayoutItemModel[], o: { help?: string; count?: boolean; collapsed?: boolean; when?: RecordWhen } = {}): LayoutItemModel => {
    const wrong = items.find((item) => item.kind !== 'section' && item.kind !== 'related')
    if (wrong) throw new Error(`l.group "${title}" holds sections and related tables, not ${wrong.kind}`)
    if (o.count && !items.some((item) => item.kind === 'related')) throw new Error(`l.group "${title}" counts the records of its related tables, and holds none`)
    return {
      kind: 'group',
      title,
      items: items as GroupItemModel[],
      ...(o.help !== undefined && { help: o.help }),
      ...(o.count && { count: true }),
      ...(o.collapsed && { collapsed: true }),
      ...(o.when !== undefined && { when: o.when }),
    }
  },
  /**
   * A tab of the record page holding main-column items: sections, groups, related tables, custom components, maps,
   * charts, trends, galleries, history, comments, conversations and block trees. A view's tabs stand together and show as one strip, the first tab open unless the
   * address names another; items before and after them show on every tab. Throws on a sidebar item or another tab. See
   * [Tabs](docs/website/src/content/docs/reference/ui-config.mdx#tabs).
   */
  tab: (title: string, items: LayoutItemModel[], o: { when?: RecordWhen; param?: string; value?: string; gone?: string } = {}): LayoutItemModel => {
    const wrong = items.find((item) => item.kind === 'sidebar' || item.kind === 'tab' || ((item.kind === 'custom' || item.kind === 'map') && item.sidebar))
    if (wrong) throw new Error(`l.tab "${title}" holds main-column items, not ${wrong.kind === 'sidebar' || wrong.kind === 'tab' ? wrong.kind : `a sidebar ${wrong.kind}`}`)
    const problem = tabAddressProblem(o)
    if (problem) throw new Error(`l.tab "${title}": ${problem}`)
    return { kind: 'tab', title, items: items as TabItemModel[], ...(o.when !== undefined && { when: o.when }), ...(o.param !== undefined && { param: o.param }), ...(o.value !== undefined && { value: o.value }), ...(o.gone !== undefined && { gone: o.gone }) }
  },
  /** A table of the records of another resource that point at this one, directly or through a join table. */
  related: (title: string, o: Omit<RelatedModel, 'kind' | 'title'>): LayoutItemModel => ({ kind: 'related', title, ...structuredClone(o) }),
  /**
   * A map with a marker at the record's position, read from two fields in decimal degrees (WGS84), at `zoom` (default
   * 15): in the main column, or in the sidebar with `sidebar: true`. The app draws it with the map style of the server's
   * `maps` option or `PROTOBASE_MAP_STYLE_URL`, and leaves it out without one, or for a record without a position.
   */
  map: (title: string, o: { latitude: Ref; longitude: Ref; zoom?: number; sidebar?: boolean; when?: ShowWhen }): LayoutItemModel => ({
    kind: 'map',
    title,
    latitude: o.latitude.name,
    longitude: o.longitude.name,
    ...(o.zoom !== undefined && { zoom: o.zoom }),
    ...(o.sidebar && { sidebar: true as const }),
    ...(o.when !== undefined && { when: o.when }),
  }),
  /**
   * Line graphs of numeric fields of the records of `resource` that point at this one through `field`, such as a
   * machine's metric samples, over their timestamp `at`: per minute over the last hour, per 5 minutes over the last day
   * and per hour over the last week, the average or the maximum of each bucket, opening on `range` (default `1h`). A
   * bucket without a sample is a gap. Throws without a series. See
   * [Charts of related records](docs/website/src/content/docs/reference/ui-config.mdx#charts-of-related-records).
   */
  chart: (title: string, o: { resource: string; field: string; at: string; series: string[]; range?: RecordChartRange; help?: string; when?: ShowWhen }): LayoutItemModel => {
    if (o.series.length === 0) throw new Error(`l.chart "${title}" needs at least one series`)
    return {
      kind: 'chart',
      title,
      resource: o.resource,
      field: o.field,
      at: o.at,
      series: [...o.series],
      ...(o.range !== undefined && { range: o.range }),
      ...(o.help !== undefined && { help: o.help }),
      ...(o.when !== undefined && { when: o.when }),
    }
  },
  /**
   * Bars of how many records of `resource` point at this one through `field`, per `granularity` of their date or
   * timestamp `at` over `range`, with the options of a list's chart: such as an objective's shipped tasks per week over
   * 90 days. Records without an `at` are not counted. See
   * [Trends of related records](docs/website/src/content/docs/reference/ui-config.mdx#trends-of-related-records).
   */
  trend: (title: string, o: { resource: string; field: string; at: string; range: ChartRange; granularity: ChartGranularity; help?: string; when?: ShowWhen }): LayoutItemModel =>
    ({
      kind: 'trend',
      title,
      resource: o.resource,
      field: o.field,
      at: o.at,
      range: o.range,
      granularity: o.granularity,
      ...(o.help !== undefined && { help: o.help }),
      ...(o.when !== undefined && { when: o.when }),
    }) satisfies RecordTrendModel,
  /**
   * The record's changes, newest first: who made each, when, and the fields before and after, only those the user may
   * read. `limit` changes show before Show more (default 10). Needs `.history()` on the resource; a view without a
   * layout shows it last by itself. See [Record history](docs/website/src/content/docs/reference/history.mdx).
   */
  history: (title = 'History', o: { limit?: number; when?: ShowWhen } = {}): LayoutItemModel => {
    if (o.limit !== undefined && (!Number.isInteger(o.limit) || o.limit < 1)) throw new Error(`l.history "${title}": limit must be a positive whole number`)
    return {
      kind: 'history',
      title,
      ...(o.limit !== undefined && { limit: o.limit }),
      ...(o.when !== undefined && { when: o.when }),
    } satisfies HistorySectionModel
  },
  /**
   * The record's comments, oldest first, with who wrote each and when, and a box to write one; `@` mentions someone who
   * may read the record. Needs `.comments()` on the resource; a view without a layout shows it last by itself. See
   * [Record comments](docs/website/src/content/docs/reference/comments.mdx).
   */
  comments: (title = 'Comments', o: { when?: ShowWhen } = {}): LayoutItemModel =>
    ({
      kind: 'comments',
      title,
      ...(o.when !== undefined && { when: o.when }),
    }) satisfies CommentsSectionModel,
  /**
   * The record's conversation: the latest messages of `resource` whose relation `field` points at the record, oldest
   * first, each `text` under its `sender` and `time`, `limit` at first (default 50) and earlier ones on request. The text
   * shows as markdown when the message resource's view marks it `.markdown()`, and as sanitised HTML when `.html()`. With
   * `calls`, the tool calls of another resource pointing at the record show between the messages in time order. Pair it
   * with `l.composer` to write one.
   * Throws on a `limit` that is not a positive whole number. See
   * [Conversations](docs/website/src/content/docs/reference/ui-config.mdx#conversations).
   */
  thread: (title: string, o: Omit<ThreadSectionModel, 'kind' | 'title'>): LayoutItemModel => {
    if (o.limit !== undefined && (!Number.isInteger(o.limit) || o.limit < 1)) throw new Error(`l.thread "${title}": limit must be a positive whole number`)
    return { kind: 'thread', title, ...structuredClone(o) } satisfies ThreadSectionModel
  },
  /**
   * A box that adds a message to the record's conversation: each send creates a record of `resource` with the text in
   * `text` and the record's key in its relation `field`, for a user who may create them. See
   * [Conversations](docs/website/src/content/docs/reference/ui-config.mdx#conversations).
   */
  composer: (o: Omit<ComposerSectionModel, 'kind'>): LayoutItemModel => ({ kind: 'composer', ...structuredClone(o) }) satisfies ComposerSectionModel,
  /**
   * A tree of layout blocks, written in JSX as a composed page's, inside the page's own record: `@root` in a path, and the
   * record a bare name reaches last, so `{{@root.id}}` or `{{id}}` reads its key from the address and `{{@root.owner_id}}`
   * a field read beside the tree's reads, never before them. The server checks it against the resources when it starts
   * and plans its reads as a page's. Its root is any element but a `Page`; it sets no page parameters or tabs of its own.
   * See [Record pages](docs/website/src/content/docs/reference/layouts.md#record-pages).
   */
  blocks: (tree: BlockElementModel, o: { when?: ShowWhen; actions?: ActionModel[] | ((a: BlockActions) => ActionModel[]) } = {}): LayoutItemModel => {
    if (typeof tree !== 'object' || tree === null || typeof tree.type !== 'string' || !Array.isArray(tree.children)) throw new Error('l.blocks takes one layout element, such as <Thread ... />')
    const own = typeof o.actions === 'function' ? o.actions(blockActions) : o.actions
    return { kind: 'blocks', tree: structuredClone(tree), ...(o.when !== undefined && { when: o.when }), ...(own && own.length > 0 && { actions: structuredClone(own) }) } satisfies BlocksSectionModel
  },
  /**
   * A component of the project, registered in `protobase.ui.tsx` under its name, drawn where it is listed: in the main
   * column, or in the sidebar with `sidebar: true`. The record page stays around it, with its title, breadcrumbs,
   * actions and save; the component reads the record with `useLayoutRecord()`. A client that cannot draw it, one
   * without the component or the web when it throws, shows `fallback` in its place: any main-column item in the main
   * column, conversations and other custom components included, sidebar maps and sidebar custom components in the
   * sidebar, or `[]` for nothing. Throws on any other fallback item.
   */
  custom: <P extends object>(component: ComponentRef<P>, o: { title?: string; props?: ViewProps<P>; sidebar?: boolean; when?: ShowWhen; fallback?: LayoutItemModel[] } = {}): LayoutItemModel => {
    const name = customComponent(component as ComponentRef<never>, 'l.custom')
    const wrong = o.fallback?.find((item) => !fitsFallback(item, o.sidebar === true))
    if (wrong) throw new Error(`l.custom(${name}) falls back to ${o.sidebar ? 'sidebar maps and custom components' : 'main-column items'}, not ${fallbackItemName(wrong)}`)
    return {
      kind: 'custom',
      component: name,
      ...(o.title !== undefined && { title: o.title }),
      ...(o.props && { props: markFieldRefs(o.props) as Record<string, JsonValue> }),
      ...(o.sidebar && { sidebar: true as const }),
      ...(o.when !== undefined && { when: o.when }),
      ...(o.fallback && { fallback: o.fallback as CustomFallbackItemModel[] }),
    }
  },
}
