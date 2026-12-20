import type {
  ActionModel,
  BlockElementModel,
  AppAddress,
  CreateModel,
  ExportModel,
  FilterWidgetModel,
  HelpWhen,
  LayoutItemModel,
  PageWidth,
  RecordMode,
  ConversationPageModel,
  SaveFeedback,
  SortSpec,
  NamedListModel,
  NavModel,
  NavMarksModel,
  NavRecentModel,
  ListDisplayModel,
  ListDragModel,
  ResourceModel,
  SaveSearchModel,
  SearchesOfModel,
  SignInPromptModel,
  ViewModel,
} from './model'
import { addressPlaceholders } from './address-template'
import { formNamePattern } from './form-address'
import { layoutItems } from './layout-items'
import { isMenuHref } from './menu-href'
import { viewOfList } from './named-list'
import { recordPageItems } from './record-page-items'
import { navRecentErrors } from './nav-recent'
import { membersRule, membersTitle, membersTitleFrom, recordPageErrors } from './record-page'
import { navStartErrors } from './nav-start'
import { createRefs, ref, type FieldRefs, type Ref } from './refs'
import { actions } from './view-actions'
import { chartModel, type ChartInput } from './view-chart'
import { formModel, type FormInput } from './view-form'
import { columns as listColumns, isListColumn, type ListColumn } from './view-columns'
import { boardErrors, customComponent, datesErrors, displayErrors, displayFields, displays, type ComponentRef } from './view-displays'
import { FieldView } from './view-field'
import { widgets } from './view-widgets'

// What a named list's builder may set; anything else would be silently ignored.
const namedListParts = new Set(['resource', 'names', 'nav', 'help', 'list', 'filters', 'chart'])

type FieldsOf<R extends { readonly $fields: unknown }> = R['$fields']

// The saved search's own fields: text for the filter and name, a timestamp for when its results were last opened.
const searchesOfErrors = (searches: SearchesOfModel, resource: ResourceModel) => {
  const typed = (role: string, name: string | undefined, type: string) =>
    name === undefined || resource.fields[name]?.type === type ? [] : [`${role} "${name}" is not a ${type} field of the resource`]
  return [
    ...typed('filter', searches.filter, 'text'),
    ...typed('name', searches.name, 'text'),
    ...typed('unseen.seenAt', searches.unseen?.seenAt, 'timestamp'),
    ...(searches.controls ?? []).flatMap((name) => (['enum', 'boolean'].includes(resource.fields[name]?.type ?? '') ? [] : [`control "${name}" is not an enum or boolean field of the resource`])),
    ...(searches.limit === undefined || (Number.isInteger(searches.limit) && searches.limit > 0) ? [] : ['limit must be a positive whole number']),
  ]
}

/**
 * `nav(...)` with `recent.status` and the fields of `recent.marks` limited to the resource's fields, and `recent.pulse`
 * only beside a status.
 *
 * @inline
 */
type NavInput<R extends { readonly $fields: unknown }> = Omit<NavModel, 'recent'> & {
  recent?: Omit<NavRecentModel, 'status' | 'pulse' | 'marks'> & {
    marks?: string | { [K in keyof NavMarksModel]?: keyof FieldsOf<R> & string }
  } & ({ status: keyof FieldsOf<R> & string; pulse?: string[] } | { status?: never; pulse?: never })
}

/** The `r` of `.fields((r) => ...)`: a field view per field of the resource, to give hints such as `.label()`. */
export type FieldViews<R extends {
  /** The resource's fields, as `resource(...)` declares them. */
  readonly $fields: unknown
}> = {
  readonly [K in keyof FieldRefs<FieldsOf<R>> & string]: FieldView<K, NonNullable<FieldRefs<FieldsOf<R>>[K]['$value']>>
}

/**
 * A view of a resource, as `view(...)` starts it: how the admin shows it. Each method returns a new view, so one view
 * can build on another. See [UI config](docs/website/src/content/docs/reference/ui-config.mdx).
 */
export class ViewBuilder<R extends {
  /** The resource's fields, as `resource(...)` declares them. */
  readonly $fields: unknown
}> {
  /** @internal */
  constructor(
    /** @internal */
    readonly state: ViewModel,
  ) {}

  /** What a record and the records are called, such as "New repair" and "Repairs"; the resource name in words by default. */
  names(names: { singular: string; plural: string }) {
    return this.next({ names })
  }

  /** The resource's icon in the sidebar, bottom bar and user menu; a table without one. See [Sidebar icons](docs/website/src/content/docs/reference/sidebar.md#sidebar-icons). */
  icon(icon: string) {
    return this.next({ icon })
  }

  /** Shows this view only to users with one of these roles; a view without roles is the default. */
  forRoles(roles: string[]) {
    return this.next({ roles })
  }

  /** The field shown as this record's title. Throws when the field does not exist. */
  title(pick: (r: FieldRefs<FieldsOf<R>>) => Ref) {
    return this.next({ title: pick(this.refs()).name })
  }

  /**
   * A title derived per reader, in place of `title`. Given one field, a reader field of the resource (`.reader()`), the
   * title is that field's value, which the server works out for each reader. Given a rule, `rule` names a function of
   * the project's UI `titles`, which gets the record with the `fields` picked and the signed-in reader in the browser;
   * the built-in `members` rule is the reader field naming the record after the people of the one field picked other
   * than the reader, which the server adds. The record's key shows while it is empty. Throws when a field does not exist.
   *
   * @example
   * ```ts
   * .titleFrom((r) => r.display_title)
   * .titleFrom('members', (r) => [r.member_ids])
   * ```
   */
  titleFrom(pick: (r: FieldRefs<FieldsOf<R>>) => Ref): ViewBuilder<R>
  titleFrom(rule: string, pick: (r: FieldRefs<FieldsOf<R>>) => Ref[]): ViewBuilder<R>
  titleFrom(rule: string | ((r: FieldRefs<FieldsOf<R>>) => Ref), pick?: (r: FieldRefs<FieldsOf<R>>) => Ref[]) {
    if (typeof rule === 'function') {
      const reader = rule(this.refs()).name
      return this.next({ titleFrom: { reader, fields: [reader] } })
    }
    const fields = pick!(this.refs()).map((ref) => ref.name)
    if (rule === '') throw new Error(`View "${this.state.resource}": titleFrom needs the name of a rule`)
    if (fields.length === 0) throw new Error(`View "${this.state.resource}": titleFrom "${rule}" reads no fields`)
    if (rule === membersRule && fields.length !== 1) throw new Error(`View "${this.state.resource}": titleFrom "${membersRule}" reads one field of user ids`)
    return this.next({ titleFrom: rule === membersRule ? membersTitleFrom(fields[0]!) : { rule, fields } })
  }

  /**
   * How a record shows in the global search: a bold `title` of one or more fields joined by spaces (default: `title`)
   * and a `subtitle` field under it, replaced by the search field the text matched when that is neither.
   */
  searchResult(pick: (r: FieldRefs<FieldsOf<R>>) => { title?: Ref | Ref[]; subtitle?: Ref }) {
    const { title, subtitle } = pick(this.refs())
    const titles = title === undefined ? [] : Array.isArray(title) ? title : [title]
    return this.next({ searchResult: { ...(titles.length > 0 && { title: titles.map((ref) => ref.name) }), ...(subtitle && { subtitle: subtitle.name }) } })
  }

  /**
   * Where the resource sits in the sidebar; `recent` lists a few of its records under the entry (see
   * [Sidebar](docs/website/src/content/docs/reference/sidebar.md#recent-records)), and `tenant: 'current'` opens it on the
   * caller's own tenant (see [The current organization](docs/website/src/content/docs/reference/sidebar.md#the-current-organization)),
   * `create` links to the create form under it (see [Create link](docs/website/src/content/docs/reference/sidebar.md#create-link)),
   * `start` names the record the app opens at `/` (see [Start record](docs/website/src/content/docs/reference/sidebar.md#start-record)),
   * and `recent.row` what each record's row shows after its title (see [Row content](docs/website/src/content/docs/reference/sidebar.md#row-content)).
   */
  nav(nav: NavInput<R>) {
    const row = nav.recent?.row
    if (row === undefined) return this.next({ nav })
    if (typeof row !== 'object' || row === null || typeof row.type !== 'string' || !Array.isArray(row.children)) throw new Error('nav.recent.row takes one layout element, such as <Field source="status" label={false} />')
    return this.next({ nav: { ...nav, recent: { ...nav.recent!, row: structuredClone(row) } } })
  }

  /** A line under the list's title. */
  help(help: string) {
    return this.next({ help })
  }

  /** Hints per field, such as `{ total: r.total.prefix('€').decimals(2) }`; calls add up. */
  fields(build: (r: FieldViews<R>) => Record<string, FieldView>) {
    const built = build(createRefs((name) => new FieldView(name)))
    const fields = Object.fromEntries(Object.values(built).map((v) => [v.name, v.props]))
    return this.next({ fields: { ...this.state.fields, ...fields } })
  }

  /**
   * The list: its table's `columns`, fields or columns of related records (`c.related`), `sort`, `search` and a `filter` it opens with, the
   * columns that are `editable` in their cell, and other `displays` to switch to (`d.cards`, `d.map`, `d.board`, `d.calendar`, `d.timeline`, `d.custom`), one of which
   * may be the `default` the list opens in, and what `drag` lets a user change by dragging, nothing unless it says.
   * Throws when display or column names collide, `default` names none or an editable field is not among the columns. See
   * [Editing in the list](docs/website/src/content/docs/reference/ui-config.mdx#editing-in-the-list).
   */
  list(
    build: (
      r: FieldRefs<FieldsOf<R>>,
      d: typeof displays,
      c: typeof listColumns,
    ) => {
      columns: Array<Ref | ListColumn>
      sort?: Array<[Ref, 'asc' | 'desc']>
      search?: Ref[]
      filter?: string
      editable?: Ref[]
      displays?: ListDisplayModel[]
      default?: string
      drag?: ListDragModel
    },
  ) {
    const { columns, sort, search, filter, editable, displays: shown = [], default: opens, drag } = build(this.refs(), displays, listColumns)
    const related = columns.filter(isListColumn).map(({ kind: _, ...column }) => column)
    const names = columns.map((column) => column.name)
    const repeated = names.find((name, index) => names.indexOf(name) !== index)
    if (repeated !== undefined) throw new Error(`View "${this.state.resource}": the list has two columns named "${repeated}"`)
    const stray = editable?.find((ref) => !names.includes(ref.name))
    if (stray) throw new Error(`View "${this.state.resource}": editable field "${stray.name}" is not among the list's columns`)
    const list = {
      columns: names,
      ...(related.length > 0 && { relatedColumns: related }),
      ...(sort && { sort: sort.map(([ref, dir]) => [ref.name, dir]) as SortSpec }),
      ...(search && { search: search.map((ref) => ref.name) }),
      ...(filter !== undefined && filter !== '' && { filter }),
      ...(editable && editable.length > 0 && { editable: editable.map((ref) => ref.name) }),
      ...(shown.length > 0 && { displays: shown }),
      ...(opens !== undefined && { default: opens }),
      ...(drag && { drag: { ...drag } }),
    }
    const errors = displayErrors(list)
    if (errors.length > 0) throw new Error(`View "${this.state.resource}": ${errors.join('; ')}`)
    return this.next({ list })
  }

  /**
   * The filter widgets above the list, in order, each on a `.filterable()` field: `w.facets`, `w.dateRange`, `w.range`,
   * `w.toggle` and `w.flags`. Together they write the list's `?filter=`.
   */
  filters(build: (r: FieldRefs<FieldsOf<R>>, w: typeof widgets) => FilterWidgetModel[]) {
    return this.next({ filters: build(this.refs(), widgets) })
  }

  /**
   * Another list of this resource, with its own sidebar entry and address (`/<resource>?list=<name>`). `build` gets a
   * fresh view and sets its `names` (the sidebar entry, required), `nav`, `help`, `list`, `filters` and `chart`, none of
   * which come from the view's own list. Its records open at the resource's own address. Throws on a name that does not
   * fit an address or repeats, on anything else set, on `nav.recent`, and in `toModel` when the view has `listOf` or
   * `searchesOf`. See [More than one list](docs/website/src/content/docs/reference/ui-config.mdx#more-than-one-list).
   */
  namedList(name: string, build: (v: ViewBuilder<R>) => ViewBuilder<R>) {
    const where = `View "${this.state.resource}": named list "${name}"`
    if (!formNamePattern.test(name)) throw new Error(`${where}: its name goes in its address, so it takes lowercase letters, digits, - and _`)
    if (this.state.lists?.some((entry) => entry.name === name)) throw new Error(`${where} is declared twice`)
    const start = view<R>(this.state.resource)
    const { state } = build(start)
    const extra = Object.keys(state).filter((key) => !namedListParts.has(key) && state[key as keyof ViewModel] !== start.state[key as keyof ViewModel])
    if (extra.length > 0) throw new Error(`${where} sets ${extra.join(', ')}; a named list takes names, nav, help, list, filters and chart`)
    if (!state.names) throw new Error(`${where} needs .names(...), its sidebar entry`)
    if (state.nav?.recent) throw new Error(`${where}: recent records are the view's own, not a named list's`)
    const named: NamedListModel = {
      name,
      names: state.names,
      filters: state.filters,
      ...(state.nav && { nav: state.nav }),
      ...(state.help !== undefined && { help: state.help }),
      ...(state.list && { list: state.list }),
      ...(state.chart && { chart: state.chart }),
    }
    return this.next({ lists: [...(this.state.lists ?? []), named] })
  }

  /**
   * The record page, as items of `l` in order: sections, sidebar cards, related records, maps and custom components.
   * Without it the page shows one section with every field.
   */
  layout(build: (r: FieldRefs<FieldsOf<R>>) => LayoutItemModel[]) {
    return this.next({ layout: build(this.refs()) })
  }

  /**
   * A chart above the list, following its filters: records per `granularity` over a date or timestamp `field`, or
   * records per value of `groupBy`, such as a status or a relation, as bars or a donut of the `limit` largest (default
   * 10), counted or with `sum` or `average` that of a numeric field.
   */
  chart(build: (r: FieldRefs<FieldsOf<R>>) => ChartInput) {
    return this.next({ chart: chartModel(build(this.refs())) })
  }

  /**
   * A public form that creates a record of this resource for anyone, signed in or not, at `/-/forms/<name>`: the
   * `fields` a visitor fills in, the `thanks` shown once it is sent, a `title` (the view's singular name by default) and
   * how many submissions one client may send `perMinute` (default 5). The `anonymous` role must grant `create` of those
   * fields; the form is the only way it creates. Each call adds a form. Throws on a name that does not fit an address, no
   * or repeated fields, or an empty `thanks`. See [Public forms](docs/website/src/content/docs/reference/forms.mdx).
   */
  form(build: (r: FieldRefs<FieldsOf<R>>) => FormInput) {
    return this.next({ forms: [...(this.state.forms ?? []), formModel(build(this.refs()))] })
  }

  /**
   * How the record page opens to a user who may change the record: `edit`, the default, as its form; `read` as a read
   * view, its sections as tables of labels and values, with an Edit button to the form; `locked` as the form, locked
   * until Edit is pressed. A user who may not change it gets the read view in every mode. The form has its own address
   * (`edit: true`), so it opens in a new tab and Back leaves it. See [The record page](docs/website/src/content/docs/reference/ui-config.mdx#read-view-and-edit).
   */
  recordMode(recordMode: RecordMode) {
    return this.next({ recordMode })
  }

  /**
   * How the record page draws its tabs (`l.tab`): `pills`, the default, side by side in a box, or `underline`, words
   * over a rule under the one shown, as a composed page's `Tabs` are.
   */
  tabStrip(tabStrip: 'pills' | 'underline') {
    if (tabStrip !== 'pills' && tabStrip !== 'underline') throw new Error(`.tabStrip() takes pills or underline, not ${String(tabStrip)}`)
    return this.next({ tabStrip })
  }

  /**
   * When the help lines of the view's fields and sections show: `always`, the default, or only while the record is
   * `editing`, on its form; a field's `.help(text, { when })` or a section's `helpWhen` says otherwise for its own.
   */
  helpWhen(helpWhen: HelpWhen) {
    return this.next({ helpWhen })
  }

  /** Where the record page shows that it saved: a toast (the default) or the Save button. */
  saveFeedback(saveFeedback: SaveFeedback) {
    return this.next({ saveFeedback })
  }

  /**
   * How wide the standard record page is: a centred `column`, the default, or the `full` width of the content pane, its
   * sidebar cards still beside the sections. See [The record page](docs/website/src/content/docs/reference/ui-config.mdx#page-width).
   */
  recordWidth(recordWidth: PageWidth) {
    return this.next({ recordWidth })
  }

  /**
   * The field the record page shows as a badge beside its title, in the field's `valueColors` and labels, such as a
   * verdict; without it an enum field named `status` shows there. Throws when the field does not exist, or is neither
   * an enum nor shown with `.format('badge')`. See
   * [The record page](docs/website/src/content/docs/reference/ui-config.mdx#read-only-values-and-a-title-badge).
   */
  titleBadge(pick: (r: FieldRefs<FieldsOf<R>>) => Ref) {
    return this.next({ titleBadge: pick(this.refs()).name })
  }

  /**
   * Whether the list page offers Import, which creates or updates records from an .xlsx, CSV or JSON file the user
   * picks (`true`, the default, to users who may create records); `.import(false)` turns it off. `.import('table')`
   * makes it a new table users add from the file instead, as the Tables list of user tables does. See
   * [Importing records](docs/website/src/content/docs/reference/ui-config.mdx#importing-records).
   */
  import(enabled: boolean | 'table') {
    return this.next({ import: enabled })
  }

  /**
   * The named actions of the record page's action rail, which composed pages can put on buttons too: `a.update`,
   * `a.remove` and `a.link` need no code, `a.action` runs a handler the app registers.
   */
  actions(build: (a: typeof actions) => ActionModel[]) {
    return this.next({ actions: build(actions) })
  }

  /**
   * The list page shows the records this relation field points at instead of this resource's rows, in their own view's
   * list with its displays, filters and search: the listings among a member's favorites, say. The record pages stay this
   * resource's. Throws in `toModel` when the field is not a relation.
   */
  listOf(pick: (r: FieldRefs<FieldsOf<R>>) => Ref) {
    return this.next({ listOf: pick(this.refs()).name })
  }

  /**
   * What a visitor who is not signed in is told about this resource, which they could use once signed in: on its list
   * page, in place of the list, and in the dialog of a card's favorite button or a list's "Save search" button that
   * saves here. The page offers "Sign in", and a way to make an account: the page `signUp` names, or the app's own sign-up
   * when the server has [open sign-up](docs/website/src/content/docs/reference/auth.md#open-sign-up). With it, the resource keeps its place in the bottom
   * bar and the sidebar of visitors. Throws when `signUp.href` is not `https:`, `http:` or `mailto:`. See
   * [Sign-in prompts](docs/website/src/content/docs/reference/ui-config.mdx#sign-in-prompts).
   */
  signIn(prompt: SignInPromptModel) {
    if (prompt.signUp && !isMenuHref(prompt.signUp.href)) throw new Error(`View "${this.state.resource}": signIn signUp.href must start with https://, http:// or mailto:`)
    return this.next({ signIn: structuredClone(prompt) })
  }

  /**
   * A "Save search" button on the list page while its filter narrows it: it saves the filter as a record of `resource`,
   * the signed-in user's own, whose view lists them with `.searchesOf(...)`, and takes it off again while pressed. A
   * visitor is told what signing in gives, when that view has `.signIn(...)`. See
   * [Saved searches](docs/website/src/content/docs/reference/ui-config.mdx#saved-searches).
   */
  saveSearch(search: SaveSearchModel) {
    return this.next({ saveSearch: { ...search } })
  }

  /**
   * Whether the list page offers Export, which saves its rows as an Excel or CSV file built in the browser: `false`
   * takes it away, `{ maxRows }` limits how many rows a file holds. A list offers it by default. It only shapes the
   * page: the rows and fields a file holds are those the list API gives the user. Throws when `maxRows` is not a
   * positive whole number. See [Exports](docs/website/src/content/docs/reference/ui-config.mdx#exports).
   */
  export(options: false | ExportModel) {
    if (options && options.maxRows !== undefined && !(Number.isInteger(options.maxRows) && options.maxRows > 0)) {
      throw new Error(`View "${this.state.resource}": export maxRows must be a positive whole number`)
    }
    return this.next({ export: options && { ...options } })
  }

  /**
   * Records are created on `page`, a composed page of the app's own, in place of the create form: `/<resource>/new`
   * shows it with the address's `values`, and the list's New button opens it for whoever may open the page, whatever the
   * resource's `create` access. So the resource's API can refuse creates (`create: never`) while the page creates
   * through an API function. The server refuses a page that does not exist when it starts. See
   * [Create pages](docs/website/src/content/docs/reference/ui-config.mdx#create-pages).
   */
  create(options: CreateModel) {
    return this.next({ create: { ...options } })
  }

  /**
   * The record page at `/<resource>/<key>` is `component`, a component of the app's own declared with `component(...)`
   * and exported from `protobase.ui.tsx`, filling the content area beside the sidebar and under the top bar, where the
   * page does not scroll. It reads the record with `useLayoutRecord()`. The standard record page stays at the record's
   * address with `standard: true`, which the component links to; it shows instead while the component is missing or
   * when it throws. Throws when `component` is a built-in block. See
   * [Full-area record pages](docs/website/src/content/docs/reference/ui-config.mdx#full-area-record-pages).
   *
   * `focus: true` draws it on a focus page, with the bar's state, Save, the record's actions and panels; the form
   * `(r) => ({ surface: r.body })` needs no component: the surface is one field, drawn by its field type. See
   * [Focus pages](docs/website/src/content/docs/reference/ui-config.mdx#focus-pages).
   *
   * `{ focus: true, tree }` draws the focus page from blocks, rooted in a `FocusPage` from `@protobase/layout`: its
   * surface, and the `FocusSlot`s, `FocusActions`, `FocusNotice`s and `FocusPanel`s that fill the page, with no
   * component of the app's own. The server checks the tree as it starts. See
   * [Focus page blocks](docs/website/src/content/docs/reference/blocks.mdx#focus-pages).
   *
   * `{ frame: <Console /> }` fills the page with a frame element declared with `needs: 'record'` (or `'page'`), the
   * record's own visual, such as a remote console, drawn as tall as the area; the frame links to the standard page with
   * `standard: true`. Its fallback draws where it does not run. See
   * [Full-area frames](docs/website/src/content/docs/reference/frames.md#a-record-page).
   *
   * `conversation` makes the page the record's conversation, filling the area with no component of the app's own: a
   * header, the messages that point at the record and a box that sends one. A conversation with `members` titles its
   * record after them for each reader, as `.titleFrom('members', ...)` does, unless the view sets its own. See
   * [Conversation pages](docs/website/src/content/docs/reference/ui-config.mdx#conversation-pages).
   */
  record(options: { component: ComponentRef<never>; focus?: boolean } | { focus: true; tree: BlockElementModel } | { frame: BlockElementModel } | { conversation: ConversationPageModel } | ((r: FieldRefs<FieldsOf<R>>) => { surface: Ref })) {
    if (typeof options === 'function') return this.next({ record: { surface: options(this.refs()).surface.name } })
    if ('conversation' in options) return this.next({ record: { conversation: structuredClone(options.conversation) } })
    if ('frame' in options) {
      const needs = typeof options.frame?.frame === 'object' && options.frame.frame !== null ? (options.frame.frame as { needs?: unknown }).needs : undefined
      if (needs !== 'record' && needs !== 'page') throw new Error(`View "${this.state.resource}": record({ frame }) takes an element of a frame declared with needs: 'record' or 'page', such as <Console />`)
      return this.next({ record: { frame: true, tree: structuredClone(options.frame) } })
    }
    if ('tree' in options) return this.next({ record: { focus: true, tree: structuredClone(options.tree) } })
    return this.next({ record: { component: customComponent(options.component, 'record component'), ...(options.focus && { focus: true }) } })
  }

  /**
   * The list page at `/<resource>` is `tree`: a `ListPage` root with the list page's blocks inside it, such as
   * `ListHeader`, `ListFilters` and `ListDisplay`, in any order and among `Row`, `Column`, `Box`, `Text` and `Link`.
   * Each block draws its part from the list's state and the view's config, so moving the filters under the display is
   * writing `<ListFilters />` after `<ListDisplay />`. A `ListPage` without children draws the default page. The server
   * checks the tree as it starts. See
   * [The list page](docs/website/src/content/docs/reference/ui-config.mdx#the-list-page).
   */
  listPage(tree: BlockElementModel) {
    if (typeof tree !== 'object' || tree === null || typeof tree.type !== 'string' || !Array.isArray(tree.children)) throw new Error(`View "${this.state.resource}": listPage takes one layout element, a <ListPage>`)
    return this.next({ listPage: structuredClone(tree) })
  }

  /**
   * The standard record page at `/<resource>/<key>` is `tree`: a `RecordPage` root with the record page's blocks inside
   * it, such as `RecordTitle`, `RecordColumns`, `RecordMain` and `RecordSidebar`, in any order and among `Row`,
   * `Column`, `Box`, `Text` and `Link`. The record's items go in its one `RecordMain`, each `l.*` item written as its
   * block: `<Section title="Issue" fields={['title']} />` for `l.section`, `<Related ... />` for `l.related`, and
   * `<RecordTabs><RecordTab title="...">...</RecordTab></RecordTabs>` for `l.tab`s. They become the view's layout, so
   * a view takes them either here or in `.layout(...)`; an empty `RecordMain` draws `.layout(...)`. A `RecordPage`
   * without children draws the default page. Throws in `toModel` on an item that does not fit. See
   * [Arranging the record page](docs/website/src/content/docs/reference/ui-config.mdx#arranging-the-record-page).
   */
  recordPage(tree: BlockElementModel) {
    if (typeof tree !== 'object' || tree === null || typeof tree.type !== 'string' || !Array.isArray(tree.children)) throw new Error(`View "${this.state.resource}": recordPage takes one layout element, a <RecordPage>`)
    return this.next({ recordPage: structuredClone(tree) })
  }

  /**
   * A record's page opens `to` in its place, replacing the address in the history, `{{field}}` in its resource, key and
   * run replaced by the record's values: a workflow run's opens its workflow's page with the run on the graph. A list
   * of addresses opens the first whose `{{field}}`s all have a value in the record, as a row button's choices do: a
   * message opens in its channel, else in its direct message. Links that know the record's fields, such as the top bar's
   * search results, point at it too. A caller who cannot see where a choice leads skips it, and a record no choice fits
   * gets its own page. With `when`, a condition on the record's own fields such as `parent_id:*`, only a record it holds
   * for opens elsewhere: a branch app's page opens its parent's on the branch's tab. Throws on an empty list. See
   * [Open elsewhere](docs/website/src/content/docs/reference/ui-config.mdx#open-elsewhere).
   */
  recordOpens(to: AppAddress | readonly AppAddress[], o: { when?: string } = {}) {
    const choices = Array.isArray(to) ? [...to] : [to as AppAddress]
    if (choices.length === 0) throw new Error(`View "${this.state.resource}": recordOpens needs at least one address`)
    return this.next({ recordOpens: structuredClone(choices), ...(o.when !== undefined && { recordOpensWhen: o.when }) })
  }

  /**
   * The create form at `/<resource>/new` is `tree`, a `CreatePage` of `@protobase/layout`'s blocks: `FieldInput`s draw
   * the fields each by its field type's own editor, in `Section`s, `Steps` and conditions over `@form.<field>`, and
   * `<CreatePage />` with no children draws the default form, from the view's sections. Its `defaults` name an API
   * function whose answer fills the fields nobody gave, such as a generated password. The server checks the tree as it
   * starts. Throws on a tree that is no `CreatePage`, and beside `.create({ page })`. See
   * [Create forms as trees](docs/website/src/content/docs/reference/ui-config.mdx#create-forms-as-trees).
   */
  createPage(tree: BlockElementModel) {
    if (tree.custom || tree.type !== 'CreatePage') throw new Error(`View "${this.state.resource}": createPage takes a <CreatePage> tree, not <${tree.type}>`)
    return this.next({ createPage: structuredClone(tree) })
  }

  /**
   * The resource's create address opens `to` in place of the form, replacing the address in the history, `{{field}}`
   * filled from the address's values, for a record that is made where it is used: a workflow's test run opens in the
   * workflow's page. An address that does not give every such field shows the form.
   */
  createOpens(to: AppAddress) {
    return this.next({ createOpens: structuredClone(to) })
  }

  /**
   * This resource holds saved searches of `resource`, which a list page saves with `.saveSearch(...)`: its list page
   * shows each of the user's searches with its filters, its `controls` to change in place, the records it finds (with
   * `unseen`, newest first, those new since the user last opened its results marked) and a link to all of them. Throws in
   * `toModel` when `filter` or `name` is not a text field, `unseen.seenAt` not a timestamp or a control not an enum or
   * boolean field.
   * See [Saved searches](docs/website/src/content/docs/reference/ui-config.mdx#saved-searches).
   */
  searchesOf(
    pick: (r: FieldRefs<FieldsOf<R>>) => {
      resource: string
      filter: Ref
      name?: Ref
      controls?: Ref[]
      unseen?: { seenAt: Ref; field: string }
      limit?: number
    },
  ) {
    const { resource, filter, name, controls, unseen, limit } = pick(this.refs())
    const searches: SearchesOfModel = {
      resource,
      filter: filter.name,
      ...(name && { name: name.name }),
      ...(controls && { controls: controls.map((control) => control.name) }),
      ...(unseen && { unseen: { seenAt: unseen.seenAt.name, field: unseen.field } }),
      ...(limit !== undefined && { limit }),
    }
    return this.next({ searchesOf: searches })
  }

  /** With the resource's model, also verifies the title and `titleFrom`, search result and list display fields, related column names, a gallery's image, `listOf`, `searchesOf`, the sidebar's `recent` group and `tenant`, and the forms' fields. */
  toModel(resource?: ResourceModel): ViewModel {
    const { title, titleFrom, titleBadge, nav, searchResult, list, listOf } = this.state
    if (resource && title !== undefined && !Object.hasOwn(resource.fields, title)) {
      throw new Error(`View "${this.state.resource}": title field "${title}" does not exist on the resource`)
    }
    if (resource && titleBadge !== undefined && !Object.hasOwn(resource.fields, titleBadge)) {
      throw new Error(`View "${this.state.resource}": title badge field "${titleBadge}" does not exist on the resource`)
    }
    if (resource && titleBadge !== undefined && resource.fields[titleBadge]!.type !== 'enum' && this.state.fields[titleBadge]?.format !== 'badge') {
      throw new Error(`View "${this.state.resource}": title badge field "${titleBadge}" is no enum and has no .format('badge'), so it would not fit a badge`)
    }
    // The built-in members reader field is the server's to add, so only the field of user ids it reads is the resource's
    const titleReads = titleFrom && 'members' in titleFrom && titleFrom.members !== undefined ? [titleFrom.members] : titleFrom?.fields
    const unknownTitleField = resource ? titleReads?.find((name) => !Object.hasOwn(resource.fields, name)) : undefined
    if (unknownTitleField !== undefined) throw new Error(`View "${this.state.resource}": titleFrom field "${unknownTitleField}" does not exist on the resource`)
    const missing = resource ? [...(searchResult?.title ?? []), ...(searchResult?.subtitle ? [searchResult.subtitle] : [])].filter((name) => !Object.hasOwn(resource.fields, name)) : []
    if (missing.length > 0) throw new Error(`View "${this.state.resource}": search result field "${missing[0]}" does not exist on the resource`)
    for (const display of resource ? (list?.displays ?? []) : []) {
      const unknown = displayFields(display).find((name) => !Object.hasOwn(resource!.fields, name))
      if (unknown !== undefined) throw new Error(`View "${this.state.resource}": display "${display.name}" names field "${unknown}", which the resource does not have`)
      if (display.kind === 'cards' && display.image !== undefined && resource!.fields[display.image]!.type !== 'file') {
        throw new Error(`View "${this.state.resource}": display "${display.name}" shows "${display.image}" as its image, which is not a file field`)
      }
      const flag = display.kind === 'cards' ? display.flags?.find((name) => resource!.fields[name]!.type !== 'boolean') : undefined
      if (flag !== undefined) throw new Error(`View "${this.state.resource}": display "${display.name}" shows "${flag}" as a flag, which is not a boolean field`)
      const board = display.kind === 'board' ? boardErrors(display, resource!, list?.drag?.board) : []
      if (board.length > 0) throw new Error(`View "${this.state.resource}": display "${display.name}": ${board.join('; ')}`)
      const dates = display.kind === 'calendar' || display.kind === 'timeline' ? datesErrors(display, resource!) : []
      if (dates.length > 0) throw new Error(`View "${this.state.resource}": display "${display.name}": ${dates.join('; ')}`)
    }
    const clash = resource ? list?.relatedColumns?.find((column) => Object.hasOwn(resource.fields, column.name)) : undefined
    if (clash) throw new Error(`View "${this.state.resource}": related column "${clash.name}" has the name of a field of the resource`)
    const groupTitles = new Set<string>()
    const tabs = this.state.layout.flatMap((item, index) => (item.kind === 'tab' ? [{ item, index }] : []))
    const apart = tabs.find((tab, at) => at > 0 && tab.index !== tabs[at - 1]!.index + 1)
    if (apart) throw new Error(`View "${this.state.resource}": tabs stand together, and "${apart.item.title}" is apart from the others`)
    const tabTitles = new Set<string>()
    for (const { item } of tabs) {
      if (tabTitles.has(item.title)) throw new Error(`View "${this.state.resource}": two tabs are titled "${item.title}"`)
      tabTitles.add(item.title)
    }
    for (const item of this.state.layout.flatMap((item) => (item.kind === 'tab' ? item.items : [item]))) {
      if (item.kind !== 'group') continue
      if (groupTitles.has(item.title)) throw new Error(`View "${this.state.resource}": two groups are titled "${item.title}"`)
      groupTitles.add(item.title)
    }
    for (const item of resource ? layoutItems(this.state.layout) : []) {
      if (item.kind !== 'gallery' || item.image === undefined) continue
      if (!Object.hasOwn(resource!.fields, item.image)) throw new Error(`View "${this.state.resource}": gallery "${item.title}" names field "${item.image}", which the resource does not have`)
      if (resource!.fields[item.image]!.type !== 'file') throw new Error(`View "${this.state.resource}": gallery "${item.title}" shows "${item.image}" as its image, which is not a file field`)
    }
    if (resource && listOf !== undefined && (!Object.hasOwn(resource.fields, listOf) || resource.fields[listOf]!.type !== 'relation')) {
      throw new Error(`View "${this.state.resource}": listOf names "${listOf}", which is not a relation field of the resource`)
    }
    const searchErrors = resource && this.state.searchesOf ? searchesOfErrors(this.state.searchesOf, resource) : []
    if (searchErrors.length > 0) throw new Error(`View "${this.state.resource}": searchesOf ${searchErrors.join('; ')}`)
    for (const form of resource ? (this.state.forms ?? []) : []) {
      const unknown = form.fields.find((name) => !Object.hasOwn(resource!.fields, name))
      if (unknown !== undefined) throw new Error(`View "${this.state.resource}": form "${form.name}" names field "${unknown}", which the resource does not have`)
    }
    if (nav?.tenant === 'current' && !list) throw new Error(`View "${this.state.resource}": nav.tenant narrows the opening filter of the list, so the view needs .list(...)`)
    const tenantField = resource?.tenant === undefined ? undefined : resource.fields[resource.tenant]
    if (resource && nav?.tenant === 'current' && !tenantField?.filterable) {
      throw new Error(`View "${this.state.resource}": nav.tenant opens the list on the current tenant, so the resource needs .tenant() on a .filterable() field`)
    }
    if (this.state.create && this.state.createPage) throw new Error(`View "${this.state.resource}": .create({ page }) and .createPage(tree) both say what /${this.state.resource}/new shows; keep one`)
    if (typeof nav?.create === 'object' && nav.create.label.trim() === '') throw new Error(`View "${this.state.resource}": nav.create needs a label, or true for "New <singular>"`)
    const recentErrors = resource && nav?.recent ? navRecentErrors(nav.recent, resource) : []
    if (recentErrors.length > 0) throw new Error(`View "${this.state.resource}": nav.recent ${recentErrors.join('; ')}`)
    const conversation = this.state.record && 'conversation' in this.state.record ? this.state.record.conversation : undefined
    if (nav?.recent?.unread && !conversation?.readPosition) throw new Error(`View "${this.state.resource}": nav.recent.unread counts from the conversation's read positions, so the view needs .record({ conversation }) with readPosition`)
    if (nav?.recent?.typing && !conversation?.typing) throw new Error(`View "${this.state.resource}": nav.recent.typing shows the typing of the record's conversation, so the view needs .record({ conversation }) with typing`)
    const startErrors = resource && nav?.start ? navStartErrors(nav.start, resource) : []
    if (startErrors.length > 0) throw new Error(`View "${this.state.resource}": nav.start ${startErrors.join('; ')}`)
    const opensUnknown = resource ? (this.state.recordOpens ?? []).flatMap(addressPlaceholders).find((name) => !Object.hasOwn(resource.fields, name)) : undefined
    if (opensUnknown !== undefined) throw new Error(`View "${this.state.resource}": recordOpens names field "${opensUnknown}", which the resource does not have`)
    if (this.state.lists?.length && (listOf !== undefined || this.state.searchesOf)) {
      throw new Error(`View "${this.state.resource}": named lists cannot go with listOf or searchesOf, which replace the list page`)
    }
    const pageErrors = resource ? recordPageErrors(this.state.record, resource) : []
    if (pageErrors.length > 0) throw new Error(`View "${this.state.resource}": record ${pageErrors.join('; ')}`)
    for (const named of this.state.lists ?? []) new ViewBuilder<R>(viewOfList(this.state, named.name)!).toModel(resource)
    return structuredClone({ ...this.state, ...this.recordPageModel(), ...(!titleFrom && membersTitle(this.state.record)) })
  }

  // A record page's own tree with its RecordMain's items taken out as the view's layout; nothing without one
  private recordPageModel(): Partial<Pick<ViewModel, 'recordPage' | 'layout'>> | undefined {
    if (!this.state.recordPage) return
    const { tree, items } = recordPageItems(this.state.recordPage, `View "${this.state.resource}" recordPage`)
    if (!items) return { recordPage: tree }
    if (this.state.layout.length > 0) throw new Error(`View "${this.state.resource}": the record's items go either in .layout(...) or in recordPage's RecordMain, not both`)
    return { recordPage: tree, layout: items }
  }

  private refs() {
    return createRefs<FieldRefs<FieldsOf<R>>>(ref)
  }

  private next(patch: Partial<ViewModel>) {
    return new ViewBuilder<R>({ ...this.state, ...patch })
  }
}

/**
 * Starts the view of a resource: how the admin shows it. Pass the resource's type, so every field reference (`r.status`)
 * is checked against it. See [UI config](docs/website/src/content/docs/reference/ui-config.mdx).
 *
 * @example
 * ```ts
 * import { view } from '@protobase/schema'
 * import type { repairs } from './data'
 *
 * export const repairsView = view<typeof repairs>('repairs')
 *   .names({ singular: 'Repair', plural: 'Repairs' })
 *   .list((r) => ({ columns: [r.number, r.status, r.booked_on], sort: [[r.booked_on, 'desc']] }))
 * ```
 */
export const view = <R extends {
  /** The resource's fields, as `resource(...)` declares them. */
  readonly $fields: unknown
}>(resource: string) =>
  new ViewBuilder<R>({ resource, fields: {}, filters: [], layout: [], actions: [] })
