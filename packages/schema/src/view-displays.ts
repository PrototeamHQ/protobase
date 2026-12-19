import { cardGridErrors, type CardGridModel } from './card-grid'
import { fieldRefsIn, markFieldRefs } from './field-ref'
import type { BlockElementModel, BoardCallsModel, BoardDragModel, CardFavoriteModel, CardPhotosModel, JsonValue, ListDisplayModel, ListDragModel, RelatedColumnModel, ResourceModel } from './model'
import type { Ref } from './refs'
import type { ListColumn } from './view-columns'

/** A custom component as `component(name)` from `@protobase/layout` declares it. */
export type ComponentRef<P> = ((props: P) => unknown) & {
  /** The name it is registered under. */
  readonly blockName: string
  /** Whether it is the project's or a plugin's, rather than a built-in block. */
  readonly custom: boolean
}

/** A custom component's props as a view gives them: plain data, or `r.field` where it takes a field's name. */
export type ViewProps<P> = { [K in keyof Omit<P, 'children'>]: P[K] extends string ? P[K] | Ref : P[K] }

/** @inline */
type Naming = { name?: string; label?: string; icon?: string }

const naming = ({ label, icon }: Naming) => ({ ...(label !== undefined && { label }), ...(icon !== undefined && { icon }) })

/** The most photos a card steps through, its own image among them, each marked by a dot: a list includes this many of each record's photos. */
export const cardPhotoLimit = 10

/** The name of the list's own display, which every list has. */
export const tableDisplay = 'table'

/** The component of a custom display or section, which must be a project's, not a built-in block. */
export const customComponent = (component: ComponentRef<never>, where: string) => {
  if (!component.custom) throw new Error(`${where} takes a component declared with component(...), not the built-in block ${component.blockName}`)
  return component.blockName
}

const isElement = (value: unknown): value is BlockElementModel =>
  typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string' && Array.isArray((value as { children?: unknown }).children)

/** A card's tree of layout blocks as the display keeps it: plain data of its own. */
const cardTree = (tree: unknown, where: string): BlockElementModel => {
  if (!isElement(tree)) throw new Error(`${where} takes one layout element, such as <Field source="status" />`)
  return structuredClone(tree)
}

export const displays = {
  /**
   * A card per record: `image`, a file field shown as a picture across the card's top, then `title` (default: the
   * view's title) over `subtitle`, `badge` drawn as a badge with its value labels, `amount` the first of its fields with a
   * value in bold, such as a purchase price or a rent, `code` its value in full as a block of monospaced text that wraps,
   * such as a shell command, and a few small `meta` fields such as dates. `footer` is a line at
   * the card's bottom of its fields with a value, joined by bullets. `flags` are boolean fields shown as small badges of their labels when true, such as a garden or parking.
   * `dots` are related columns of the list (`c.related`), each a line of its dots under the rest of the card, with the
   * colours, order and hover cards they have in the table; a column with no records for the row shows no line.
   * With `card`, a tree of layout blocks draws each card's content instead, once per record with that record as
   * `@root`, such as `<Column><Field source="title" label={false} /><ChipField source="status" /></Column>`: it holds
   * only blocks that read nothing of their own, and reads only the record's own fields, its relations' names and its
   * lookups, which the list's read selects; the server checks it against the resource when it starts and prunes it
   * for each caller (see [Card trees](docs/website/src/content/docs/reference/ui-config.mdx#card-trees)). `card` may
   * instead be a component of the project or a plugin, which draws each card's content from the row of those fields
   * (`{ row }`); without either, or when the component throws, the card is the built-in one. With `photos`, the built-in card's
   * picture gets arrows through the `image` of the records of another resource that point at the card's record, after
   * its own `image`, ten pictures at most; they come with the list's records, so its dots mark the one shown from the
   * start. A list's cards displays name the same `photos`. With `favorite`, a heart in the card's top right corner saves
   * the record to the signed-in user's own records of another resource, such as favorites, and takes it off again; a
   * visitor who is not signed in is told why to sign in. `minWidth` is the narrowest a card gets in the grid before a row
   * holds one card fewer (240 by default), and how wide each card is in a row that scrolls sideways (256 by default);
   * `gap` is the space between cards (12 by default); both in whole pixels, checked as the config loads. Named `cards`
   * unless `name` says otherwise.
   */
  cards: (
    fields: { image?: Ref; title?: Ref; subtitle?: Ref; amount?: Ref[]; badge?: Ref; code?: Ref; meta?: Ref[]; footer?: Ref[]; flags?: Ref[]; dots?: ListColumn[] },
    o: Naming & CardGridModel & { card?: ComponentRef<never> | BlockElementModel; photos?: CardPhotosModel; favorite?: CardFavoriteModel } = {},
  ): ListDisplayModel => ({
    kind: 'cards',
    name: o.name ?? 'cards',
    ...naming(o),
    ...(fields.image && { image: fields.image.name }),
    ...(fields.title && { title: fields.title.name }),
    ...(fields.subtitle && { subtitle: fields.subtitle.name }),
    ...(fields.amount && { amount: fields.amount.map((ref) => ref.name) }),
    ...(fields.badge && { badge: fields.badge.name }),
    ...(fields.code && { code: fields.code.name }),
    ...(fields.meta && { meta: fields.meta.map((ref) => ref.name) }),
    ...(fields.footer && { footer: fields.footer.map((ref) => ref.name) }),
    ...(fields.flags && { flags: fields.flags.map((ref) => ref.name) }),
    ...(fields.dots && { dots: fields.dots.map((column) => column.name) }),
    ...(typeof o.card === 'function' && { card: customComponent(o.card, 'd.cards card') }),
    ...(o.card !== undefined && typeof o.card !== 'function' && { cardTree: cardTree(o.card, 'd.cards card') }),
    ...(o.photos && { photos: { ...o.photos } }),
    ...(o.favorite && { favorite: { ...o.favorite } }),
    ...(o.minWidth !== undefined && { minWidth: o.minWidth }),
    ...(o.gap !== undefined && { gap: o.gap }),
  }),
  /**
   * A map of the records at their `latitude` and `longitude`, filterable fields in decimal degrees, drawn with the app's
   * map style. It asks for the records in its view as it pans and zooms: from far out a count for each part of the map,
   * which zooms in when chosen, closer in the records. A marker stands for the records that lie close together at the
   * zoom; choosing it shows their card at the map's bottom, with arrows through them. The card is the one of the cards display named `cards`, the list's first cards display
   * when it names none, or the record's title alone without one. A record's position is approximate when its boolean
   * `approximate` field is true, or its `exact` field false: its marker is drawn hollow and says so, and close enough in
   * an area is drawn around it, the GeoJSON polygon or line its `area` field holds, else a circle of its `radius` field
   * in metres, else one of `defaultRadius`. Named `map` unless `name` says otherwise. See
   * [Approximate positions](docs/website/src/content/docs/reference/ui-config.mdx#approximate-positions).
   */
  map: (
    fields: { latitude: Ref; longitude: Ref; approximate?: Ref; exact?: Ref; radius?: Ref; area?: Ref },
    o: Naming & { cards?: string; defaultRadius?: number } = {},
  ): ListDisplayModel => ({
    kind: 'map',
    name: o.name ?? 'map',
    ...naming(o),
    latitude: fields.latitude.name,
    longitude: fields.longitude.name,
    ...(o.cards !== undefined && { cards: o.cards }),
    ...(fields.approximate && { approximate: fields.approximate.name }),
    ...(fields.exact && { exact: fields.exact.name }),
    ...(fields.radius && { radius: fields.radius.name }),
    ...(o.defaultRadius !== undefined && { defaultRadius: o.defaultRadius }),
    ...(fields.area && { area: fields.area.name }),
  }),
  /**
   * A column per value of the enum field `by`, in the order the field lists them, each headed by its value label and how
   * many of the list's records have it; with a column for records without a value when the field may be empty. Each
   * column pages through the list API with the list's filter and search, its value added, in the list's order. A card
   * shows `title` (default: the view's title) over `subtitle`, with `badge` and a few small `meta` fields, as the built-in
   * card of `d.cards` does, and opens the record. With the list's `drag: { board: true }`, dragging a card to another
   * column, or picking it up with Space and moving it with the arrow keys, saves the record with `by` set to that
   * column's value, as one update with its ETag, so the resource's access rules and `validate` decide, and a refusal
   * puts the card back and says why; with `drag: { board: { calls } }` only between the columns it names, each drop
   * calling that column's API function; with `drag: { rank: true }` a card moves within its column too. `by` must be
   * a filterable enum field. With `card`, a tree of layout blocks draws each card's content, as it does for `d.cards`.
   * Named `board` unless `name` says otherwise. See
   * [Boards](docs/website/src/content/docs/reference/ui-config.mdx#boards).
   */
  board: (fields: { by: Ref; title?: Ref; subtitle?: Ref; badge?: Ref; meta?: Ref[] }, o: Naming & { card?: BlockElementModel } = {}): ListDisplayModel => ({
    kind: 'board',
    name: o.name ?? 'board',
    ...naming(o),
    by: fields.by.name,
    ...(fields.title && { title: fields.title.name }),
    ...(fields.subtitle && { subtitle: fields.subtitle.name }),
    ...(fields.badge && { badge: fields.badge.name }),
    ...(fields.meta && { meta: fields.meta.map((ref) => ref.name) }),
    ...(o.card !== undefined && { cardTree: cardTree(o.card, 'd.board card') }),
  }),
  /**
   * The records on the days from `start` to `end` (or on their start day alone), in a month grid of whole weeks or a
   * week grid, with weeks from Monday and days in UTC. It loads only the days shown through the list API, with the
   * list's filter and search, in start order. An event shows `title` (default: the view's title), after its time for a
   * timestamp, and opens the record. Dragging an event to another day, or picking it up with Space and moving it with
   * the arrow keys, saves the record with `start` and `end` moved by the same days, as one update with its ETag, so the
   * resource's access rules and `validate` decide, and a refusal puts the event back and says why. `start` must be a
   * filterable date or timestamp field and `end` a filterable field of the same type. Named `calendar` unless `name`
   * says otherwise. See [Calendars](docs/website/src/content/docs/reference/ui-config.mdx#calendars).
   */
  calendar: (fields: { start: Ref; end?: Ref; title?: Ref }, o: Naming = {}): ListDisplayModel => ({
    kind: 'calendar',
    name: o.name ?? 'calendar',
    ...naming(o),
    start: fields.start.name,
    ...(fields.end && { end: fields.end.name }),
    ...(fields.title && { title: fields.title.name }),
  }),
  /**
   * The records as bars from the day of `start` to the day of `end` (or their start day alone), one row each, over a
   * week, a month or a quarter, in lanes by the values of `group`, with weeks from Monday. It loads only the days shown
   * through the list API, with the list's filter and search, in start order, as a calendar does. A bar shows `title`
   * (default: the view's title) and opens the record. Dragging a bar along its row, or picking it up with Space and
   * moving it with the arrow keys, saves the record with `start` and `end` moved by the same days, as one update with
   * its ETag, so the resource's access rules and `validate` decide, and a refusal puts the bar back and says why.
   * `start` must be a filterable date or timestamp field and `end` a filterable field of the same type. Named
   * `timeline` unless `name` says otherwise. See [Timelines](docs/website/src/content/docs/reference/ui-config.mdx#timelines).
   */
  timeline: (fields: { start: Ref; end?: Ref; group?: Ref; title?: Ref }, o: Naming = {}): ListDisplayModel => ({
    kind: 'timeline',
    name: o.name ?? 'timeline',
    ...naming(o),
    start: fields.start.name,
    ...(fields.end && { end: fields.end.name }),
    ...(fields.group && { group: fields.group.name }),
    ...(fields.title && { title: fields.title.name }),
  }),
  /**
   * The list drawn by a component of the project, registered in `protobase.ui.tsx` under its name. It gets `props` and
   * reads the rows with `useListDisplay()`; `fields` are the fields it shows, fetched with relation names.
   */
  custom: <P extends object>(component: ComponentRef<P>, o: Naming & { name: string; label: string; fields: Ref[]; props?: ViewProps<P> }): ListDisplayModel => ({
    kind: 'custom',
    name: o.name,
    label: o.label,
    ...naming({ icon: o.icon }),
    component: customComponent(component as ComponentRef<never>, 'd.custom'),
    fields: o.fields.map((ref) => ref.name),
    ...(o.props && { props: markFieldRefs(o.props) as Record<string, JsonValue> }),
  }),
  /**
   * The list drawn by a frame element, declared with `frame()` of `@protobase/layout` with `needs: 'list'`: its bundle
   * gets the rows the list page loads, of `fields`, with the list's filter, search and order, and runs the view's
   * actions on them. See [Frame elements](docs/website/src/content/docs/reference/frames.md#a-list-display).
   */
  frame: (element: BlockElementModel, o: Naming & { name: string; label: string; fields: Ref[] }): ListDisplayModel => {
    const needs = typeof element?.frame === 'object' && element.frame !== null ? (element.frame as { needs?: unknown }).needs : undefined
    if (needs !== 'list') throw new Error(`d.frame takes an element of a frame declared with needs: 'list', such as <TaskMap />`)
    return { kind: 'frame', name: o.name, label: o.label, ...naming({ icon: o.icon }), frame: structuredClone(element), fields: o.fields.map((ref) => ref.name) }
  },
}

const displayName = /^[a-z][a-zA-Z0-9-]*$/

/** What is wrong with a list's displays and default, by their names alone. */
export const displayErrors = (list: { displays?: ListDisplayModel[]; default?: string; relatedColumns?: RelatedColumnModel[] }): string[] => {
  const names = (list.displays ?? []).map((display) => display.name)
  return [
    ...names.filter((name) => !displayName.test(name)).map((name) => `display name "${name}" must start with a lowercase letter and hold only letters, digits and dashes`),
    ...names.filter((name) => name === tableDisplay).map(() => `"${tableDisplay}" is the list's own display; give the display another name`),
    ...names.filter((name, index) => names.indexOf(name) !== index).map((name) => `display "${name}" is defined twice`),
    ...(list.displays ?? []).flatMap((display) =>
      display.kind === 'map' && display.cards !== undefined && !list.displays!.some((other) => other.kind === 'cards' && other.name === display.cards)
        ? [`display "${display.name}" names cards "${display.cards}", which is not a cards display of the list`]
        : [],
    ),
    ...(list.displays ?? []).flatMap((display) =>
      display.kind === 'cards'
        ? (display.dots ?? []).filter((name) => !list.relatedColumns?.some((column) => column.name === name)).map((name) => `display "${display.name}" shows dots of "${name}", which is not a related column of the list`)
        : [],
    ),
    ...(list.displays ?? []).flatMap((display) => (display.kind === 'cards' ? cardGridErrors(display).map((error) => `display "${display.name}": ${error}`) : [])),
    ...(list.displays ?? []).flatMap((display) => (display.kind === 'map' ? approximateErrors(display).map((error) => `display "${display.name}": ${error}`) : [])),
    ...(list.default === undefined || list.default === tableDisplay || names.includes(list.default) ? [] : [`default "${list.default}" is not one of the displays (${[tableDisplay, ...names].join(', ')})`]),
  ]
}

// An area surrounds an approximate position, so it needs the field that says which positions are.
const approximateErrors = (display: Extract<ListDisplayModel, { kind: 'map' }>) => {
  const { approximate, exact, radius, defaultRadius, area } = display
  if (approximate !== undefined && exact !== undefined) return ['name approximate or exact, not both']
  const surrounds = radius !== undefined || defaultRadius !== undefined || area !== undefined
  return [
    ...(surrounds && approximate === undefined && exact === undefined ? ['an area around approximate positions needs the approximate or exact field'] : []),
    ...(defaultRadius === undefined || (Number.isFinite(defaultRadius) && defaultRadius > 0) ? [] : [`defaultRadius ${defaultRadius} is not a number of metres above 0`]),
  ]
}

/**
 * What makes a board unable to put the records in columns, a `by` field that is no filterable enum, or unable to move
 * its cards as the list's `drag.board` says: a `set` field it cannot write, or a column it names that `by` or `set` has
 * no value for.
 */
export const boardErrors = (display: Extract<ListDisplayModel, { kind: 'board' }>, model: ResourceModel, drag?: ListDragModel['board']): string[] => {
  const field = Object.hasOwn(model.fields, display.by) ? model.fields[display.by]! : undefined
  // An unknown field is reported with every display's fields
  if (!field) return []
  if (field.type !== 'enum') return [`"${display.by}" on ${model.name} is ${field.type}, not an enum, whose values are the board's columns`]
  if (!field.filterable) return [`"${display.by}" on ${model.name} is not filterable, and each column of the board filters by its value`]
  if (typeof drag !== 'object') return []
  if ('calls' in drag) return boardCallErrors(display.by, field.enumValues ?? [], drag)
  return boardDragErrors(display.by, field.enumValues ?? [], drag, model)
}

// What keeps a `drag.board` of `calls` from moving the cards of a board by `by`, whose columns are `values`: a column it
// names that `by` has no value for. The server checks that the functions exist.
const boardCallErrors = (by: string, values: string[], { calls }: BoardCallsModel): string[] => {
  const columns = Object.keys(calls)
  if (columns.length === 0) return ['drag.board calls a function for no column: name at least one']
  return columns.filter((value) => !values.includes(value)).map((value) => `drag.board calls a function for column "${value}", which is no value of "${by}"`)
}

// What keeps a `drag.board` of `set` and `columns` from moving the cards of a board by `by`, whose columns are `values`
const boardDragErrors = (by: string, values: string[], { set = by, columns }: BoardDragModel, model: ResourceModel): string[] => {
  const unknown = columns?.filter((value) => !values.includes(value)) ?? []
  if (unknown.length > 0) return unknown.map((value) => `drag.board takes cards in column "${value}", which is no value of "${by}"`)
  const target = Object.hasOwn(model.fields, set) ? model.fields[set]! : undefined
  if (!target) return [`drag.board sets "${set}", which ${model.name} does not have`]
  if (target.readOnly) return [`drag.board sets "${set}", which is read-only`]
  if (target.type !== 'enum') return []
  return (columns ?? values).filter((value) => !target.enumValues?.includes(value)).map((value) => `drag.board sets "${set}" to "${value}", which is no value of "${set}"`)
}

/** What makes a calendar or a timeline unable to place the records on days: a `start` that is no filterable date or timestamp, or an `end` that is no filterable field of its type. */
export const datesErrors = (display: Extract<ListDisplayModel, { kind: 'calendar' | 'timeline' }>, model: ResourceModel): string[] => {
  const known = (name: string) => (Object.hasOwn(model.fields, name) ? model.fields[name]! : undefined)
  const start = known(display.start)
  const end = display.end === undefined ? undefined : known(display.end)
  // An unknown field is reported with every display's fields
  if (!start) return []
  if (start.type !== 'date' && start.type !== 'timestamp') return [`start "${display.start}" on ${model.name} is ${start.type}, not a date or timestamp`]
  const unfilterable = (name: string) => `${name === display.start ? 'start' : 'end'} "${name}" on ${model.name} is not filterable, and the ${display.kind} filters by it for the days it shows`
  return [
    ...(start.filterable ? [] : [unfilterable(display.start)]),
    ...(end && end.type !== start.type ? [`end "${display.end}" on ${model.name} is ${end.type}, not ${start.type} like start "${display.start}"`] : []),
    ...(end && end.type === start.type && !end.filterable ? [unfilterable(display.end!)] : []),
  ]
}

/** Every field a display names: what it shows, a map's position and the fields saying how exact it is, a board's columns, a calendar's dates, a timeline's dates and lanes, and the field references in a custom display's props. */
export const displayFields = (display: ListDisplayModel): string[] => {
  if (display.kind === 'map') return [display.latitude, display.longitude, display.approximate, display.exact, display.radius, display.area].filter((name): name is string => name !== undefined)
  if (display.kind === 'custom') return [...display.fields, ...fieldRefsIn(display.props)]
  if (display.kind === 'frame') return display.fields
  if (display.kind === 'board') return [display.by, display.title, display.subtitle, display.badge, ...(display.meta ?? [])].filter((name): name is string => name !== undefined)
  if (display.kind === 'calendar') return [display.start, display.end, display.title].filter((name): name is string => name !== undefined)
  if (display.kind === 'timeline') return [display.start, display.end, display.group, display.title].filter((name): name is string => name !== undefined)
  return [display.image, display.title, display.subtitle, ...(display.amount ?? []), display.badge, display.code, ...(display.meta ?? []), ...(display.footer ?? []), ...(display.flags ?? [])].filter((name): name is string => name !== undefined)
}
