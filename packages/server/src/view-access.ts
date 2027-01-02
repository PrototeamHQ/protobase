import { conditionReadable, recordPageForCaller, resolveFieldPath, rootedConditionProblems, sampledFilterErrors, readFilterErrors, type LayoutNode } from '@protobase/layout'
import { isRecordCondition } from '@protobase/schema'
import type { RecordPageModel, ActionInputModel, BlockElementModel, AppAddress, ActionModel, ActionRun, CardFavoriteModel, FlowStep, CardPhotosModel, ChartModel, CommentsSectionModel, ComposerSectionModel, FieldViewModel, FilterWidgetModel, GalleryModel, GroupModel, HistorySectionModel, LayoutItemModel, ListDisplayModel, ListModel, MapSectionModel, NamedListModel, RecordChartModel, RecordTrendModel, NavModel, NavRecentModel, NavStartModel, RelatedColumnModel, RelatedModel, ResourceModel, SaveSearchModel, SearchesOfModel, SearchResultModel, TabItemModel, TitleFromModel, TabModel, ThreadSectionModel, ViewModel } from '@protobase/schema'
import { addressErrors, createValueFields, isLineField, parseTemplatePath, stepPaths, chartFields, followableRowButton, hrefPlaceholders, promptFields, navRecentErrors, navStartErrors, pruneByShape, shapes as s, tableDisplay, templatePlaceholders, textPlaceholders, type RefShape } from '@protobase/schema/internal'
import { cardFavoriteErrors } from './view-card-favorite'
import { cardPhotosErrors } from './view-card-photos'
import { pruneThreadSection } from './view-conversation'
import { pruneConversationPage } from './view-conversation-page'
import { recordChartErrors } from './view-record-chart'
import { recordTrendErrors } from './view-record-trend'
import { openErrors, relatedSectionErrors } from './view-related'
import { relatedColumnErrors } from './view-related-column'
import { searchesOfFor } from './view-saved-search'
import { actionWhenFields } from './view-action-when'

type Of<U, K extends string> = Extract<U, { kind: K }>

// Where a view's links, go steps and rules may lead the caller: the resources whose view opens a create page for them,
// and the pages their roles give them, whose names go unchecked without them
type Leads = { createPages: ReadonlySet<string>; pages?: ReadonlySet<string> }

// Columns narrow to what the caller can read; a section whose resources, fields, filter or sort they cannot use goes.
// An `open` the caller cannot use goes; the rows then open their own records. So does a `button` choice they cannot follow, and
// a card's `time` or `tone` field they cannot read.
const pruneRelated = (item: RelatedModel, resource: string, models: Record<string, ResourceModel>): RelatedModel | undefined => {
  if (isRecordCondition(item.when) && !conditionReadable(item.when, resource, models)) return undefined
  const { columns, open, button, time, tone, lines, ...rest } = item
  const target = models[item.resource]
  const readable = (name: string | undefined) => (name !== undefined && target !== undefined && Object.hasOwn(target.fields, name) ? name : undefined)
  const visible = target ? columns?.filter((column) => resolveFieldPath(models, item.resource, column).ok) : undefined
  const details = typeof lines === 'object' ? lines.details.filter((name) => target !== undefined && isLineField(target, item.field, name)) : []
  const carded: RelatedModel = { ...rest, ...(lines && { lines: details.length > 0 ? { details } : true }), ...(readable(time) && { time }), ...(readable(tone) && { tone }) }
  const narrowed: RelatedModel = visible && visible.length > 0 ? { ...carded, columns: visible } : carded
  const opened = open !== undefined && openErrors({ ...narrowed, open }, models).length === 0 ? { ...narrowed, open } : narrowed
  const followable = button !== undefined && target !== undefined && !item.lines ? followableRowButton(button, target, { models }) : undefined
  const buttoned = followable === undefined ? opened : { ...opened, button: followable }
  return relatedSectionErrors(buttoned, resource, models).length === 0 ? buttoned : undefined
}

// A chart keeps the series the caller can read, and goes with none left or when they cannot use the rest.
const pruneRecordChart = (item: RecordChartModel, resource: string, models: Record<string, ResourceModel>): RecordChartModel | undefined => {
  const target = models[item.resource]
  const series = target ? item.series.filter((name) => Object.hasOwn(target.fields, name)) : []
  if (series.length === 0) return undefined
  const narrowed = { ...item, series }
  return recordChartErrors(narrowed, resource, models).length === 0 ? narrowed : undefined
}

// A section, related table or sidebar whose record condition names what the caller cannot see goes, with its item.
const recordWhenShape = (resource: string, models: Record<string, ResourceModel>) =>
  s.map<string>((when) => (isRecordCondition(when) && !conditionReadable(when, resource, models) ? undefined : when))

// A gallery keeps the record's image when the caller can read it, and the photos when they can load them, as a card does;
// a gallery left with neither goes.
const pruneGallery = (item: GalleryModel, resource: string, model: ResourceModel, models: Record<string, ResourceModel>): GalleryModel | undefined => {
  const image = item.image !== undefined && Object.hasOwn(model.fields, item.image) ? item.image : undefined
  const photos = item.photos && cardPhotosErrors(item.photos, resource, models).length === 0 ? item.photos : undefined
  if (image === undefined && photos === undefined) return undefined
  return { kind: 'gallery', title: item.title, ...(image !== undefined && { image }), ...(photos && { photos }), ...(item.when !== undefined && { when: item.when }) }
}

// A card's dots keep the related columns the caller can use.
const withKeptDots = (display: ListDisplayModel, related: RelatedColumnModel[] = []): ListDisplayModel => {
  if (display.kind !== 'cards' || display.dots === undefined) return display
  const { dots, ...card } = display
  const kept = dots.filter((name) => related.some((column) => column.name === name))
  return kept.length > 0 ? { ...card, dots: kept } : card
}

// The list opens in its table when the display it names as its default is left out. Its columns keep the fields the
// caller can read and the related columns they can use, and its editable columns the fields the caller may write.
const tidyList = (model: ResourceModel) => ({ default: opens, displays, columns, relatedColumns, editable, ...list }: ListModel): ListModel => {
  const related = relatedColumns && relatedColumns.length > 0 ? relatedColumns : undefined
  const shown = displays && displays.length > 0 ? displays.map((display) => withKeptDots(display, related)) : undefined
  const kept = opens === tableDisplay || shown?.some((display) => display.name === opens)
  const visible = columns.filter((name) => Object.hasOwn(model.fields, name) || related?.some((column) => column.name === name))
  const writable = editable?.filter((name) => visible.includes(name) && !model.fields[name]!.readOnly)
  return {
    ...list,
    columns: visible,
    ...(related && { relatedColumns: related }),
    ...(writable && writable.length > 0 && { editable: writable }),
    ...(shown && { displays: shown }),
    ...(opens !== undefined && kept && { default: opens }),
  }
}

// A card keeps its photos only when the caller can load them; without them it shows its own image alone. It keeps its
// favorite button when the caller can save with it, or is a visitor the button's resource asks to sign in.
// An opening filter that reads a field or resource the caller cannot read goes, as the API would refuse the list with it.
const listShape = (resource: string, model: ResourceModel, models: Record<string, ResourceModel>, prompted: ReadonlySet<string>, requires: Array<keyof ListModel & string> = []) =>
  s.object<ListModel>(
    {
      // Names a related column too, so `tidyList` narrows it
      columns: s.data,
      relatedColumns: s.list(s.map<RelatedColumnModel>((column) => (relatedColumnErrors(column, resource, models).length === 0 ? column : undefined))),
      sort: s.list(s.tuple(s.field, s.data)),
      search: s.list(s.field),
      editable: s.list(s.field),
      displays: s.list(
        s.oneOf<ListDisplayModel>({
          cards: s.object<Of<ListDisplayModel, 'cards'>>({
            kind: s.data,
            name: s.data,
            label: s.data,
            icon: s.data,
            image: s.field,
            title: s.field,
            subtitle: s.field,
            amount: s.list(s.field),
            badge: s.field,
            code: s.field,
            meta: s.list(s.field),
            footer: s.list(s.field),
            flags: s.list(s.field),
            // Names related columns, which `tidyList` narrows
            dots: s.data,
            // Pruned for each caller as the rest of their /meta is built (`withCardTrees`)
            cardTree: s.data,
            photos: s.map<CardPhotosModel>((photos) => (cardPhotosErrors(photos, resource, models).length === 0 ? photos : undefined)),
            favorite: s.map<CardFavoriteModel>((favorite) => (prompted.has(favorite.resource) || cardFavoriteErrors(favorite, resource, models).length === 0 ? favorite : undefined)),
            minWidth: s.data,
            gap: s.data,
          }),
          map: s.object<Of<ListDisplayModel, 'map'>>(
            {
              kind: s.data,
              name: s.data,
              label: s.data,
              icon: s.data,
              latitude: s.field,
              longitude: s.field,
              cards: s.data,
              approximate: s.field,
              exact: s.field,
              radius: s.field,
              defaultRadius: s.data,
              area: s.field,
            },
            { requires: ['latitude', 'longitude'] },
          ),
          board: s.object<Of<ListDisplayModel, 'board'>>(
            { kind: s.data, name: s.data, label: s.data, icon: s.data, by: s.field, title: s.field, subtitle: s.field, badge: s.field, meta: s.list(s.field), cardTree: s.data },
            { requires: ['by'] },
          ),
          calendar: s.object<Of<ListDisplayModel, 'calendar'>>({ kind: s.data, name: s.data, label: s.data, icon: s.data, start: s.field, end: s.field, title: s.field }, { requires: ['start'] }),
          timeline: s.object<Of<ListDisplayModel, 'timeline'>>({ kind: s.data, name: s.data, label: s.data, icon: s.data, start: s.field, end: s.field, group: s.field, title: s.field }, { requires: ['start'] }),
          // The caller gets the rows of the fields they may read, as a frame does
          frame: s.object<Of<ListDisplayModel, 'frame'>>({ kind: s.data, name: s.data, label: s.data, icon: s.data, frame: s.data, fields: s.list(s.field) }),
        }),
      ),
      filter: s.map<string>((filter) => (readFilterErrors(models, model, filter).length === 0 ? filter : undefined)),
      default: s.data,
      drag: s.data,
    },
    { requires, after: tidyList(model) },
  )

const widgetShape = s.oneOf<FilterWidgetModel>({
  range: s.object<Of<FilterWidgetModel, 'range'>>({ kind: s.data, field: s.field, histogram: s.data, secondary: s.data }, { requires: ['field'] }),
  facets: s.object<Of<FilterWidgetModel, 'facets'>>({ kind: s.data, field: s.field, search: s.data, secondary: s.data }, { requires: ['field'] }),
  dateRange: s.object<Of<FilterWidgetModel, 'dateRange'>>({ kind: s.data, field: s.field, presets: s.data, secondary: s.data }, { requires: ['field'] }),
  toggle: s.object<Of<FilterWidgetModel, 'toggle'>>({ kind: s.data, field: s.field, secondary: s.data }, { requires: ['field'] }),
  flags: s.object<Of<FilterWidgetModel, 'flags'>>({ kind: s.data, fields: s.list(s.field, { nonEmpty: true }), label: s.data, secondary: s.data }, { requires: ['fields'] }),
})

// A form section and the field hints keep the caller's write-only fields too: the form edits one where its layout
// names it, and never shows a value of it.
const formFields = (model: ResourceModel, writeOnly: ReadonlySet<string>) => (name: string) => Object.hasOwn(model.fields, name) || writeOnly.has(name)

const sectionFields = (model: ResourceModel, writeOnly: ReadonlySet<string>) =>
  s.map<string[]>((names) => {
    const kept = names.filter(formFields(model, writeOnly))
    return kept.length > 0 ? kept : undefined
  })

// A link's text goes when it names a field the caller cannot read, so the link shows its address.
const readableLinkText = (model: ResourceModel, { linkText, ...hints }: FieldViewModel): FieldViewModel =>
  linkText === undefined || textPlaceholders(linkText).some((name) => !Object.hasOwn(model.fields, name)) ? hints : { ...hints, linkText }

// The fields an order names, such as `is_default desc, name`
const orderFields = (orderBy: string) => orderBy.split(',').map((part) => part.trim().split(/\s+/)[0]!).filter((name) => name !== '')

// A relation's choices show in their detail line only the fields the caller may read of the records offered, and none
// when they may read none; a filter or an order that names a field they cannot read goes, as the read would refuse it
const readableChoices = (model: ResourceModel, models: Record<string, ResourceModel>, name: string, writeOnly: ReadonlySet<string>, { choices, ...hints }: FieldViewModel): FieldViewModel => {
  if (!choices) return hints
  const { detail, filter, orderBy, ...rest } = choices
  const target = models[model.fields[name]?.relation?.resource ?? '']
  const readable = (detail ?? []).filter((shown) => target !== undefined && Object.hasOwn(target.fields, shown))
  // A filter that reads a field the caller may not read of the records offered, or one their form does not hold, is not
  // theirs to have: they are offered none, never every record
  const formSlots = filter === undefined ? [] : templatePlaceholders(filter).flatMap((path) => (path.startsWith('@form.') ? [path.split('.')[1]!] : []))
  const filters = filter !== undefined && target !== undefined && sampledFilterErrors(target, filter).length === 0 && formSlots.every(formFields(model, writeOnly))
  const orders = orderBy !== undefined && target !== undefined && orderFields(orderBy).every((field) => Object.hasOwn(target.fields, field))
  return { ...hints, choices: { ...rest, ...(readable.length > 0 && { detail: readable }), ...(filters && { filter }), ...(filter !== undefined && !filters && { unavailable: true as const }), ...(orders && { orderBy }) } }
}

// A relation's scan looks a record up by a field of it, so it goes when the caller may not read that field
const readableScan = (model: ResourceModel, models: Record<string, ResourceModel>, name: string, { scan, ...hints }: FieldViewModel): FieldViewModel => {
  if (!scan) return hints
  const target = models[model.fields[name]?.relation?.resource ?? '']
  return scan.by === undefined || (target !== undefined && Object.hasOwn(target.fields, scan.by)) ? { ...hints, scan } : hints
}

// A file's siblings come only through the relations the caller may read
const readableSiblings = (model: ResourceModel, { siblings, ...hints }: FieldViewModel): FieldViewModel => {
  const kept = (siblings ?? []).filter((field) => Object.hasOwn(model.fields, field))
  return { ...hints, ...(kept.length > 0 && { siblings: kept }) }
}

// A change rule whose condition or fields the caller cannot read goes, and one whose calls read a field they cannot,
// leaving them the plain change it would ask about. A go step they cannot follow goes alone: what the rule asks first and
// calls is still theirs.
const keptChangeRules = (model: ResourceModel, models: Record<string, ResourceModel>, leads: Leads, { onChange, ...hints }: FieldViewModel): FieldViewModel => {
  if (!onChange) return hints
  const kept = onChange.flatMap(({ then, ...rule }) => {
    const readable =
      (rule.when === undefined || rootedConditionProblems(rule.when, model.name, rule.root, models).length === 0) &&
      (rule.fields ?? []).every((name) => Object.hasOwn(model.fields, name)) &&
      flowReadable((then ?? []).filter((step) => !('go' in step)), model, models, leads)
    if (!readable) return []
    const steps = then?.filter((step) => !('go' in step) || flowReadable([step], model, models, leads))
    return [{ ...rule, ...(steps && steps.length > 0 && { then: steps }) }]
  })
  return { ...hints, ...(kept.length > 0 && { onChange: kept }) }
}

const fieldHints = (model: ResourceModel, models: Record<string, ResourceModel>, writeOnly: ReadonlySet<string>, leads: Leads) =>
  s.map<Record<string, FieldViewModel>>((hints) =>
    Object.fromEntries(
      Object.entries(hints)
        .filter(([name]) => formFields(model, writeOnly)(name))
        .map(([name, hint]) => [name, keptChangeRules(model, models, leads, readableSiblings(model, readableScan(model, models, name, readableChoices(model, models, name, writeOnly, readableLinkText(model, hint)))))]),
    ),
  )

// A composer creates its messages, so it needs the caller to create them with both its fields, not only update them.
// Startup checked its fields against the full models; the caller need not read them, as a write-only text is still sent.
const creates = (item: ComposerSectionModel, creatable: Readonly<Record<string, readonly string[]>>) => [item.field, item.text].every((name) => creatable[item.resource]?.includes(name))

const recordPageFor = (page: RecordPageModel, resource: string, model: ResourceModel, models: Record<string, ResourceModel>): RecordPageModel | undefined => {
  if ('surface' in page) return Object.hasOwn(model.fields, page.surface) ? page : undefined
  if (!('conversation' in page)) return page
  const conversation = pruneConversationPage(page.conversation, resource, models)
  return conversation && { conversation }
}

const layoutShape = (resource: string, model: ResourceModel, models: Record<string, ResourceModel>, writeOnly: ReadonlySet<string>, creatable: Readonly<Record<string, readonly string[]>>) => {
  const when = recordWhenShape(resource, models)
  const section = s.object<Of<LayoutItemModel, 'section'>>({ kind: s.data, title: s.data, help: s.data, helpWhen: s.data, presentation: s.data, when, fields: sectionFields(model, writeOnly) }, { requires: ['fields', 'when'] })
  const related = s.map<RelatedModel>((item) => pruneRelated(item, resource, models))
  const group = s.object<GroupModel>({ kind: s.data, title: s.data, help: s.data, count: s.data, collapsed: s.data, when, items: s.list(s.oneOf({ section, related }), { nonEmpty: true }) }, { requires: ['items', 'when'] })
  const map = s.object<MapSectionModel>({ kind: s.data, title: s.data, latitude: s.field, longitude: s.field, zoom: s.data, sidebar: s.data, when: s.data }, { requires: ['latitude', 'longitude'] })
  const main: { [K in TabItemModel['kind']]: RefShape } = {
    section,
    related,
    group,
    map,
    chart: s.map<RecordChartModel>((item) => pruneRecordChart(item, resource, models)),
    // A trend goes when the caller cannot read the records, their relation to the record or their date
    trend: s.map<RecordTrendModel>((item) => (recordTrendErrors(item, resource, models).length === 0 ? item : undefined)),
    gallery: s.map<GalleryModel>((item) => pruneGallery(item, resource, model, models)),
    history: s.object<HistorySectionModel>({ kind: s.data, title: s.data, limit: s.data, when: s.data }),
    comments: s.object<CommentsSectionModel>({ kind: s.data, title: s.data, when: s.data }),
    // A conversation goes when the caller cannot read the messages or a field each one needs; its box when they cannot create one
    thread: s.map<ThreadSectionModel>((item) => pruneThreadSection(item, resource, models)),
    composer: s.map<ComposerSectionModel>((item) => (creates(item, creatable) ? item : undefined)),
    // A block tree is pruned and planned as a composed page's once the caller's actions are known (`withRecordBlocks`)
    blocks: s.data,
  }
  return s.oneOf<LayoutItemModel>({
    ...main,
    sidebar: s.object<Of<LayoutItemModel, 'sidebar'>>({ kind: s.data, fields: s.list(s.field, { nonEmpty: true }), when }, { requires: ['fields', 'when'] }),
    // A tab whose record condition names what the caller cannot see goes, as a section does
    tab: s.object<TabModel>({ kind: s.data, title: s.data, items: s.list(s.oneOf<TabItemModel>(main), { nonEmpty: true }), when, param: s.data, value: s.data, gone: s.data }, { requires: ['items', 'when'] }),
  })
}

// A link goes when it reads a hidden field, or leads to a resource or field the caller cannot see.
const linkShape = (model: ResourceModel, models: Record<string, ResourceModel>, leads: Leads) =>
  s.map<Of<ActionRun, 'link'>>((run) => {
    const followable = 'to' in run ? addressErrors(run.to, { models, source: model, ...leads }).length === 0 : hrefPlaceholders(run.href).every((name) => Object.hasOwn(model.fields, name))
    return followable ? run : undefined
  })

// An AI action goes when the caller cannot read the field it writes or one its prompt reads. The prompt stays on the
// server, which runs the action; the app only needs to know which field it writes.
const aiShape = (model: ResourceModel) =>
  s.map<Of<ActionRun, 'ai'>>((run) => {
    const readable = [run.writes, ...promptFields(run.prompt ?? '')].every((name) => Object.hasOwn(model.fields, name))
    return readable ? { kind: 'ai', writes: run.writes } : undefined
  })

// A flow goes when a call's body or its go step reads a field of the record the caller cannot read, or its go step leads
// to a resource or page the caller cannot see; whether they may call its functions and open its dialogs `/meta` decides
// once it knows both.
const flowReadable = (steps: readonly FlowStep[], model: ResourceModel, models: Record<string, ResourceModel>, leads: Leads) => {
  const fields = steps.flatMap(stepPaths).flatMap((path) => {
    const parsed = parseTemplatePath(path)
    return parsed?.kind === 'context' ? parsed.names.slice(0, 1) : parsed?.kind === 'data' && parsed.variable === 'root' ? parsed.names.slice(0, 1) : []
  })
  const goes = steps.every((step) => !('go' in step) || typeof step.go === 'string' || addressErrors(step.go, { models, ...leads, placeholderError: () => undefined }).length === 0)
  return goes && fields.every((name) => Object.hasOwn(model.fields, name))
}

const flowShape = (model: ResourceModel, models: Record<string, ResourceModel>, leads: Leads) => s.map<Of<ActionRun, 'flow'>>((run) => (flowReadable(run.steps, model, models, leads) ? run : undefined))

// A create goes when the caller cannot read a field of the record its values read, or may not create a record of its
// resource with every field it sets; the API would refuse it.
const createShape = (model: ResourceModel, creatable: Readonly<Record<string, readonly string[]>>) =>
  s.map<Of<ActionRun, 'create'>>((run) => {
    const readable = createValueFields(run.values).every((name) => Object.hasOwn(model.fields, name))
    const writable = creatable[run.resource] !== undefined && Object.keys(run.values).every((name) => creatable[run.resource]!.includes(name))
    return readable && writable ? run : undefined
  })

// An action whose choice picks records of a resource the caller cannot read goes, and so does one whose checklist reads its
// boxes from a field of the record they cannot read.
const inputsShape = (model: ResourceModel, models: Record<string, ResourceModel>) =>
  s.map<ActionInputModel[]>((inputs) =>
    inputs.every((input) => (input.resource === undefined || Object.hasOwn(models, input.resource)) && (input.from === undefined || Object.hasOwn(model.fields, input.from))) ? inputs : undefined,
  )

// An action whose condition reads a field the caller cannot read goes: the app could not tell where it applies.
const actionWhenShape = (model: ResourceModel) => s.map<string>((when) => (actionWhenFields(when).every((name) => Object.hasOwn(model.fields, name)) ? when : undefined))

const actionShape = (model: ResourceModel, models: Record<string, ResourceModel>, leads: Leads, creatable: Readonly<Record<string, readonly string[]>>) =>
  s.object<ActionModel>(
    {
      requiresActions: s.data,
      name: s.data,
      label: s.data,
      icon: s.data,
      confirm: s.data,
      // One the caller cannot read the fields of goes, so its question is always asked
      confirmWhen: actionWhenShape(model),
      bulk: s.data,
      when: actionWhenShape(model),
      otherwise: s.data,
      reason: s.data,
      variant: s.data,
      run: s.oneOf<ActionRun>({
        update: s.object<Of<ActionRun, 'update'>>({ kind: s.data, values: s.keys({ all: true }) }, { requires: ['values'] }),
        create: createShape(model, creatable),
        delete: s.data,
        link: linkShape(model, models, leads),
        ai: aiShape(model),
        flow: flowShape(model, models, leads),
        // The server makes every open action a link as it starts (`withOpenLinks`), so a served view has none
        open: s.data,
      }),
      inputs: inputsShape(model, models),
      mailbox: s.data,
      quiet: s.data,
      stepUp: s.data,
      reload: s.data,
      report: s.data,
    },
    { requires: ['run', 'inputs', 'when'] },
  )

// A sidebar group whose status field the caller cannot read lists its records without dots; one whose filter or order
// reads a hidden field or resource goes.
// None for an empty list, which the view then leaves out
const nonEmpty = <T>(list: T[]) => (list.length > 0 ? list : undefined)

const recentFor = (recent: NavRecentModel, model: ResourceModel, models: Record<string, ResourceModel>) => {
  const { status, tones, pulse, ...rest } = recent
  const shown = status === undefined || Object.hasOwn(model.fields, status) ? recent : rest
  return navRecentErrors(shown, model).length === 0 && readFilterErrors(models, model, shown.filter ?? '').length === 0 ? shown : undefined
}

// A start record whose filter or order reads a field the caller cannot read goes, and the app opens the first entry.
const startFor = (start: NavStartModel, model: ResourceModel) => (navStartErrors(start, model).length === 0 ? start : undefined)

// Every part of a view, and what a field the caller cannot read does to it. The compiler wants a shape for each part,
// so a part added to ViewModel is named here before it reaches anyone.
const viewShape = (
  resource: string,
  model: ResourceModel,
  models: Record<string, ResourceModel>,
  prompted: ReadonlySet<string>,
  leads: Leads,
  writeOnly: ReadonlySet<string>,
  creatable: Readonly<Record<string, readonly string[]>>,
) => {
  const nav = s.object<NavModel>({ hidden: s.data, creatorsOnly: s.data, group: s.data, order: s.data, tenant: s.data, create: s.data, recent: s.map<NavRecentModel>((recent) => recentFor(recent, model, models)), start: s.map<NavStartModel>((start) => startFor(start, model)) })
  // A chart goes when the caller cannot read a field it groups, counts over or adds up
  const chart = s.map<ChartModel>((chart) => (chartFields(chart).every((name) => Object.hasOwn(model.fields, name)) ? chart : undefined))
  return s.object<ViewModel>({
    resource: s.data,
    roles: s.data,
    title: s.field,
    // A derived title reading a field the caller cannot read titles their records by the key, naming none of its fields
    titleFrom: s.map<TitleFromModel>((from) => (from.fields.every((name) => Object.hasOwn(model.fields, name)) ? from : { fields: [], unreadable: true })),
    searchResult: s.object<SearchResultModel>({ title: s.list(s.field, { nonEmpty: true }), subtitle: s.field }),
    nav,
    names: s.data,
    icon: s.data,
    help: s.data,
    fields: fieldHints(model, models, writeOnly, leads),
    list: listShape(resource, model, models, prompted),
    filters: s.list(widgetShape),
    layout: s.list(layoutShape(resource, model, models, writeOnly, creatable)),
    defaultLayout: s.data,
    chart,
    recordMode: s.data,
    tabStrip: s.data,
    helpWhen: s.data,
    saveFeedback: s.data,
    recordWidth: s.data,
    titleBadge: s.field,
    actions: s.list(actionShape(model, models, leads, creatable)),
    listOf: s.field,
    signIn: s.data,
    // The button stays for a caller who can see the searches' resource, or a visitor it asks to sign in
    saveSearch: s.map<SaveSearchModel>((search) => (prompted.has(search.resource) || models[search.resource] ? search : undefined)),
    searchesOf: s.map<SearchesOfModel>((searches) => searchesOfFor(searches, resource, models)),
    import: s.data,
    export: s.data,
    create: s.data,
    // Its tree is served pruned to what the caller may create, or as the default form of their fields (`withCreatePage`)
    createPage: s.data,
    // A caller who cannot read the field a focus page draws gets the form, and one who cannot read a conversation's messages the standard page
    record: s.map<RecordPageModel>((page) => recordPageFor(page, resource, model, models)),
    // A caller skips the choices of where a record's page leads that they cannot follow, and without one gets the record's own page
    recordOpens: s.map<AppAddress[]>((choices) => nonEmpty(choices.filter((to) => addressErrors(to, { models, source: model, ...leads }).length === 0))),
    // Read with `recordOpens` below: a caller who cannot read it gets the record's own page
    recordOpensWhen: s.data,
    createOpens: s.map<AppAddress>((to) => (addressErrors(to, { models, source: model, ...leads }).length === 0 ? to : undefined)),
    editOpens: s.map<AppAddress>((to) => (addressErrors(to, { models, source: model, ...leads }).length === 0 ? to : undefined)),
    // A list page holds no record, so its blocks name no field; the list it draws is the pruned view's
    listPage: s.data,
    // Its blocks name no field either, but for a Refresh's condition, which gives way to what it holds for a caller who cannot read it; its main column draws the pruned layout
    recordPage: s.map<BlockElementModel>((tree) => recordPageForCaller(tree as LayoutNode, resource, models) as BlockElementModel),
    // A named list is the records its opening filter keeps, so it goes with a filter the caller cannot read
    lists: s.list(s.object<NamedListModel>({ name: s.data, names: s.data, nav, help: s.data, list: listShape(resource, model, models, prompted, ['filter']), filters: s.list(widgetShape), chart }, { requires: ['list'] })),
  })
}

/**
 * The view with every reference to a field the caller cannot read removed: list columns, sort, search, opening filter and displays,
 * field hints, filter widgets, record sections, maps, galleries and frame elements' props, the chart, title, derived title and search result, the
 * actions that set or read one, and the sidebar's `recent` group. Nothing in it may name a hidden field. Related sections, charts of related records, related list columns
 * and links are checked against `models`, the caller's view of every resource, and so are `searchesOf`, cards' favorite
 * buttons and the "Save search" button; the buttons stay for a visitor when their resource is one of `prompted`, those
 * that ask the visitor to sign in. A create link may give values of any name to a resource of `createPages`, whose view
 * for the caller opens a create page. The caller's `writeOnly` fields stay in record sections and field hints only.
 * `creatable` names, per resource, the fields the caller may create a record of it with; a composer needs both of its.
 * An action or change rule that leads to a page outside `pages`, those the caller's roles give them, goes.
 */
export const pruneView = (
  view: ViewModel,
  model: ResourceModel,
  models: Record<string, ResourceModel>,
  prompted: ReadonlySet<string> = new Set(),
  createPages: ReadonlySet<string> = new Set(),
  writeOnly: ReadonlySet<string> = new Set(),
  creatable: Readonly<Record<string, readonly string[]>> = {},
  pages?: ReadonlySet<string>,
): ViewModel => {
  const pruned = pruneByShape(view, viewShape(view.resource, model, models, prompted, { createPages, ...(pages && { pages }) }, writeOnly, creatable), (name) => Object.hasOwn(model.fields, name))
  if (!pruned) throw new Error(`The view of ${view.resource} is not an object`)
  // Where the record's page opens goes with its condition: one the caller cannot read leaves them the record's own page
  if (pruned.recordOpensWhen !== undefined && (pruned.recordOpens === undefined || !conditionReadable(pruned.recordOpensWhen, view.resource, models))) {
    const { recordOpens: _opens, recordOpensWhen: _when, ...own } = pruned
    return own
  }
  return pruned
}

// A page's own elements decide whether the caller gets it, and those elements read the pruned views' actions, so the
// pages a view's record and create pages may lead to are only known once the views are pruned.
const leadsOutside = (to: AppAddress | undefined, pages: ReadonlySet<string>) => to?.kind === 'page' && !pages.has(to.page)

/** The pruned view without a record, create or edit destination that leads to a page outside `pages`, those the caller may open. */
export const prunePageDestinations = (view: ViewModel, pages: ReadonlySet<string>): ViewModel => {
  const { recordOpens, createOpens, editOpens, ...rest } = view
  const opens = nonEmpty((recordOpens ?? []).filter((to) => !leadsOutside(to, pages)))
  return {
    ...rest,
    ...(opens && { recordOpens: opens }),
    ...(createOpens && !leadsOutside(createOpens, pages) && { createOpens }),
    ...(editOpens && !leadsOutside(editOpens, pages) && { editOpens }),
  }
}
