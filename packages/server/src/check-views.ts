import { conditionProblems, parseCondition } from '@protobase/layout'
import { isRecordCondition, type ActionInputModel, type ActionRun, type AppAddress, type CardPhotosModel, type GalleryModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { actionInputErrors, addressErrors, builtInFieldTypes, addressPlaceholders, boardErrors, createValueFields, datesErrors, chartFields, displayFields, hrefField, hrefPlaceholders, layoutItems, linkActionError, promptError, promptFields, textPlaceholders, updateSetErrors, viewOfList, withLookups } from '@protobase/schema/internal'
import type { Registry } from './registry'
import { cardFavoriteErrors, favoriteOwnerErrors } from './view-card-favorite'
import { cardPhotosErrors } from './view-card-photos'
import { saveSearchErrors, searchesOfErrors } from './view-saved-search'
import { chartErrors } from './view-chart'
import { mapDisplayErrors, mapErrors } from './view-map'
import { composerSectionErrors, threadSectionErrors } from './view-conversation'
import { conversationPageErrors } from './view-conversation-page'
import { recordChartErrors } from './view-record-chart'
import { recordTrendErrors } from './view-record-trend'
import { relatedActionErrors, relatedButtonErrors, relatedSectionErrors } from './view-related'
import { relatedColumnErrors } from './view-related-column'
import { editableErrors } from './view-editable'
import { actionWhenErrors, actionWhenFields } from './view-action-when'
import { createActionErrors } from './view-create-action'
import { updateNowErrors } from './view-update-now'
import { iconFormatErrors } from './view-icon-format'
import { relationChoicesErrors } from './view-relation-choices'
import { scanErrors } from './view-scan'
import { fileSiblingsErrors } from './view-file-siblings'
import { standInErrors } from './view-stand-in'

// The fields a link action takes from the record.
const linkFields = (run: ActionRun | undefined) => (run?.kind !== 'link' ? [] : 'to' in run ? addressPlaceholders(run.to) : hrefPlaceholders(run.href))

// The fields an action sets or reads.
const actionFields = (run: ActionRun | undefined) => {
  if (run?.kind === 'update') return Object.keys(run.values)
  if (run?.kind === 'create') return createValueFields(run.values)
  if (run?.kind === 'ai') return [run.writes, ...promptFields(run.prompt ?? '')]
  return linkFields(run)
}

// A sensitive value never comes with a record, so only a record page section may name it, where it is revealed.
const sensitiveErrors = (view: ViewModel, model: ResourceModel) => {
  const sensitive = (name: string) => Boolean(model.fields[name]?.sensitive)
  const uses: Array<[string, string[]]> = [
    ['the title', [...(view.title === undefined ? [] : [view.title]), ...(view.titleFrom?.fields ?? [])]],
    ['the search result', [...(view.searchResult?.title ?? []), ...(view.searchResult?.subtitle ? [view.searchResult.subtitle] : [])]],
    ['a list column, sort or search', [...(view.list?.columns ?? []), ...(view.list?.sort ?? []).map(([name]) => name), ...(view.list?.search ?? [])]],
    ['a list display', (view.list?.displays ?? []).flatMap(displayFields)],
    ['a filter', view.filters.flatMap((widget) => (widget.kind === 'flags' ? widget.fields : [widget.field]))],
    ['the chart', view.chart ? chartFields(view.chart) : []],
    ['the sidebar', layoutItems(view.layout).flatMap((item) => (item.kind === 'sidebar' ? item.fields : []))],
    ['a map', layoutItems(view.layout).flatMap((item) => (item.kind === 'map' ? [item.latitude, item.longitude] : []))],
    ['a gallery', layoutItems(view.layout).flatMap((item) => (item.kind === 'gallery' && item.image !== undefined ? [item.image] : []))],
    ['the recent records', view.nav?.recent?.status === undefined ? [] : [view.nav.recent.status]],
    ['an action', view.actions.flatMap((action) => [...actionFields(action.run), ...actionWhenFields(action.when), ...actionWhenFields(action.confirmWhen), ...(action.inputs ?? []).flatMap((input) => input.from ?? [])])],
  ]
  return uses.flatMap(([place, names]) => [...new Set(names.filter(sensitive))].map((name) => `sensitive field "${name}" cannot be in ${place}`))
}

// A reader field is worked out per reader after a read, which no relation's label asks for, so the title, which names
// the record in every list that points at it, cannot be one: `titleFrom` derives a title from it for the reader instead.
const readerTitleErrors = (view: ViewModel, model: ResourceModel) =>
  view.title !== undefined && model.fields[view.title]?.reader !== undefined ? [`the title "${view.title}" is a reader field, which no list pointing at the record can ask for; derive the title from it with .titleFrom((r) => r.${view.title})`] : []

// Value labels belong to an enum and name only its values, so a renamed value cannot leave a label behind.
const valueLabelErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    if (!hints.valueLabels) return []
    const field = model.fields[name]
    if (field?.type !== 'enum') return [`value labels of "${name}" need an enum field`]
    return Object.keys(hints.valueLabels).filter((value) => !field.enumValues?.includes(value)).map((value) => `value label "${value}" is not a value of "${name}"`)
  })

// Value descriptions say what an enum's values mean where a form offers them, and name only its values, as value labels do.
const valueDescriptionErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    if (!hints.valueDescriptions) return []
    const field = model.fields[name]
    if (field?.type !== 'enum') return [`value descriptions of "${name}" need an enum field`]
    return Object.keys(hints.valueDescriptions).filter((value) => !field.enumValues?.includes(value)).map((value) => `value description "${value}" is not a value of "${name}"`)
  })

// Value colours fill an enum's badges and name only its values, as value labels do.
const valueColorErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    if (!hints.valueColors) return []
    const field = model.fields[name]
    if (field?.type !== 'enum') return [`value colours of "${name}" need an enum field`]
    return Object.keys(hints.valueColors).filter((value) => !field.enumValues?.includes(value)).map((value) => `value colour "${value}" is not a value of "${name}"`)
  })

// Waiting values mark an enum's values, as value colours do.
const waitingValueErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    if (!hints.waitingValues) return []
    const field = model.fields[name]
    if (field?.type !== 'enum') return [`waiting values of "${name}" need an enum field`]
    return hints.waitingValues.filter((value) => !field.enumValues?.includes(value)).map((value) => `waiting value "${value}" is not a value of "${name}"`)
  })

// A currency names what a decimal amount is in, and a sign or a size in bytes shows on a whole number, such as a stock change.
const numberHintErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    const field = model.fields[name]
    if (!field) return []
    const currency = hints.currency !== undefined && field.type !== 'decimal' ? [`currency of "${name}" needs a decimal field, not ${field.type}`] : []
    const whole = (hints.format === 'signed' || hints.format === 'bytes' || hints.format === 'decimal-bytes') && field.type !== 'integer' && field.type !== 'bigint' ? [`format('${hints.format}') of "${name}" needs an integer field, not ${field.type}`] : []
    // A span of time is a count of milliseconds, whole or not
    const duration = (hints.format === 'duration' || hints.format === 'seconds') && !['integer', 'bigint', 'decimal'].includes(field.type) ? [`format('${hints.format}') of "${name}" needs a number field of milliseconds, not ${field.type}`] : []
    // Words in place of a badge are an enum's
    const words = hints.format === 'text' && field.type !== 'enum' ? [`format('text') of "${name}" shows an enum in words, and "${name}" is ${field.type}`] : []
    return [...currency, ...whole, ...duration, ...words]
  })

// Only text runs over several lines, holds markdown or HTML or is an address to write, call or open, so a box that
// grows with it or a link to it fits no other field.
const textHints = ['multiline', 'markdown', 'html'] as const
const textFormats = new Set(['email', 'phone', 'url'])
const textHintErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    const field = model.fields[name]
    if (!field || field.type === 'text') return []
    const format = hints.format !== undefined && textFormats.has(hints.format) ? [`format('${hints.format}') of "${name}" needs a text field, not ${field.type}`] : []
    return [...textHints.filter((hint) => hints[hint]).map((hint) => `${hint} "${name}" needs a text field, not ${field.type}`), ...format]
  })

// A text shows as markdown or as HTML, not both.
const markupErrors = (view: ViewModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => (hints.markdown && hints.html ? [`"${name}" is markdown or HTML, not both`] : []))

// A link's text shows on a url link, filled from fields the record has.
const linkTextErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    if (hints.linkText === undefined) return []
    if (hints.format !== 'url') return [`link text of "${name}" needs format('url')`]
    return textPlaceholders(hints.linkText).filter((field) => !Object.hasOwn(model.fields, field)).map((field) => `link text of "${name}" names field "${field}", which ${model.name} does not have`)
  })

// A create needs a value for a field that cannot be empty and has no default, so its form cannot leave it off; a boolean
// holds one only while the form shows it.
const notOnCreateErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    const field = model.fields[name]
    if (!hints.notOnCreate || !field || field.nullable || field.default || field.readOnly) return []
    return [`notOnCreate "${name}" is a field a create needs: make it optional or give it a default`]
  })

// A link goes to an address the app has, or leaves the app; a path in the app is written as an address, and a link
// that is only a field's URL names a field the resource has.
const linkErrors = (view: ViewModel, model: ResourceModel, models: Record<string, ResourceModel>, pages: ReadonlySet<string>, createPages: ReadonlySet<string>) =>
  view.actions.flatMap(({ name, label, run }) => {
    if (run?.kind !== 'link') return []
    const error = linkActionError(label, run)
    if (error) return [`action "${name}": ${error}`]
    const field = 'href' in run ? hrefField(run.href) : undefined
    if (field !== undefined && !Object.hasOwn(model.fields, field)) return [`action "${name}": href names field "${field}", which ${model.name} does not have`]
    return 'to' in run ? addressErrors(run.to, { models, pages, source: model, createPages }).map((error) => `action "${name}": ${error}`) : []
  })

// Each address a record's page or its Edit may open is one the app has, its `{{field}}`s fields of the record
const opensErrors = (view: ViewModel, model: ResourceModel, models: Record<string, ResourceModel>, pages: ReadonlySet<string>, createPages: ReadonlySet<string>) => {
  const choices = view.recordOpens ?? []
  const where = (index: number) => (choices.length > 1 ? `recordOpens choice ${index + 1}` : 'recordOpens')
  const when = view.recordOpensWhen
  // Its condition reads the record's own fields, which a link to the record knows, such as a search result's
  const whenErrors = when === undefined ? [] : [...conditionProblems(when, view.resource, models), ...ownFieldErrors(when, model)].map((error) => `recordOpens when: ${error}`)
  const problems = (to: AppAddress, name: string) => addressErrors(to, { models, pages, source: model, createPages }).map((error) => `${name}: ${error}`)
  return [...whenErrors, ...choices.flatMap((to, index) => problems(to, where(index))), ...(view.editOpens ? problems(view.editOpens, 'editOpens') : [])]
}

// The names a condition reads that are no field of the record itself, such as a relation's field, a count or the reader
const ownFieldErrors = (when: string, model: ResourceModel) => {
  const parsed = parseCondition(when)
  if (!parsed.ok) return []
  return parsed.paths.filter((path) => !Object.hasOwn(model.fields, path)).map((path) => `"${path}" is no field of ${model.name} itself; it reads only the record's own fields`)
}

// An AI action writes, through the API, a text or enum field of the record, from a prompt that reads fields it has.
const aiActionErrors = (view: ViewModel, model: ResourceModel) =>
  view.actions.flatMap(({ name, run }) => {
    if (run?.kind !== 'ai') return []
    const prompt = promptError(run.prompt ?? '')
    const written = Object.hasOwn(model.fields, run.writes) ? model.fields[run.writes]! : undefined
    const errors = [
      ...(prompt ? [prompt] : []),
      ...promptFields(run.prompt ?? '').filter((field) => !Object.hasOwn(model.fields, field)).map((field) => `its prompt names field "${field}", which ${model.name} does not have`),
      ...(!written ? [`it writes field "${run.writes}", which ${model.name} does not have`] : []),
      ...(written && written.type !== 'text' && written.type !== 'enum' ? [`it writes "${run.writes}", which is ${written.type}, not text or an enum`] : []),
      ...(written?.readOnly ? [`it writes "${run.writes}", which is readOnly()`] : []),
    ]
    return errors.map((error) => `action "${name}": ${error}`)
  })

// A checklist whose boxes come from the record reads them from a JSON field it has.
const checklistFromError = (input: ActionInputModel, model: ResourceModel) => {
  if (input.from === undefined) return []
  const field = model.fields[input.from]
  if (input.kind === 'text') return field ? [] : [`input "${input.name}" starts from field "${input.from}", which ${model.name} does not have`]
  if (!field) return [`input "${input.name}" takes its boxes from field "${input.from}", which ${model.name} does not have`]
  return field.type === 'json' ? [] : [`input "${input.name}" takes its boxes from field "${input.from}", which is no JSON field`]
}

// Inputs are answers a handler gets or an update writes, checked as the builder checks them for a view written as data; a choice of records
// picks one of a resource the app has, and a checklist's boxes come from a field the record has.
const inputErrors = (view: ViewModel, model: ResourceModel, models: Record<string, ResourceModel>) =>
  view.actions.flatMap(({ name, run, inputs }) => {
    const update = run?.kind === 'update' ? updateSetErrors(run.values, inputs) : []
    if (!inputs) return update.map((error) => `action "${name}": ${error}`)
    const errors = [
      ...update,
      ...(run.kind !== 'update' && run.kind !== 'create' ? [`inputs are for an update or a create, and a${run.kind === 'ai' ? 'n' : ''} ${run.kind} action takes none`] : []),
      ...actionInputErrors(inputs),
      ...inputs.flatMap((input) => (input.resource !== undefined && !models[input.resource] ? [`input "${input.name}" picks from resource "${input.resource}", which the app does not have`] : [])),
      ...inputs.flatMap((input) => checklistFromError(input, model)),
    ]
    return errors.map((error) => `action "${name}": ${error}`)
  })

// A create page is a page of the app's own.
const createErrors = (view: ViewModel, pages: ReadonlySet<string>) => (view.create && !pages.has(view.create.page) ? [`create: unknown page "${view.create.page}"`] : [])

// Displays and custom sections name fields of the resource; the builder's types say so, a view written as data is checked here.
const unknownFieldErrors = (view: ViewModel, model: ResourceModel) => {
  const unknown = (names: string[], what: string) => names.filter((name) => !Object.hasOwn(model.fields, name)).map((name) => `${what} names field "${name}", which ${model.name} does not have`)
  return [
    ...(view.list?.displays ?? []).flatMap((display) => unknown(displayFields(display), `display "${display.name}"`)),
    ...layoutItems(view.layout).flatMap((item) => (item.kind === 'gallery' && item.image !== undefined ? unknown([item.image], `gallery "${item.title}"`) : [])),
  ]
}

// A field type is a built-in one, which shows the storage types it names
const widgetErrors = (view: ViewModel, model: ResourceModel) =>
  Object.entries(view.fields).flatMap(([name, hints]) => {
    if (!hints.widget) return []
    if (!Object.hasOwn(builtInFieldTypes, hints.widget.name)) return [`field "${name}" names field type "${hints.widget.name}", which is none of the built-in ones (${Object.keys(builtInFieldTypes).join(', ')}): use a format, relation choices or a frame element`]
    const of: readonly string[] = builtInFieldTypes[hints.widget.name as keyof typeof builtInFieldTypes]
    const field = model.fields[name]
    if (!field || of.includes(field.type)) return []
    return [`field "${name}" is ${field.type}, and its field type "${hints.widget!.name}" shows only ${of.join(', ')}`]
  })

// A list's records load with one set of photos, so its cards displays that show photos all name the same ones.
const sharedPhotosErrors = (view: ViewModel) => {
  const shown = (view.list?.displays ?? []).flatMap((display) => (display.kind === 'cards' && display.photos ? [{ name: display.name, photos: display.photos }] : []))
  const same = (a: CardPhotosModel, b: CardPhotosModel) => a.resource === b.resource && a.field === b.field && a.image === b.image && a.sort === b.sort
  return shown.filter(({ photos }) => !same(photos, shown[0]!.photos)).map(({ name }) => `display "${name}" photos: the list's records load with one set of photos, so name those of display "${shown[0]!.name}"`)
}

// A related column has a name no field has, and is among the list's columns.
const relatedColumnsErrors = (view: ViewModel, model: ResourceModel, models: Record<string, ResourceModel>) =>
  (view.list?.relatedColumns ?? []).flatMap((column) =>
    [
      ...(Object.hasOwn(model.fields, column.name) ? [`"${column.name}" is a field of ${model.name}`] : []),
      ...(view.list!.columns.includes(column.name) ? [] : ["it is not among the list's columns"]),
      ...relatedColumnErrors(column, view.resource, models),
    ].map((error) => `related column "${column.name}": ${error}`),
  )

// An editable field is among the list's columns and has an editor that fits in a cell.
const listEditErrors = (view: ViewModel, model: ResourceModel) =>
  (view.list?.editable ?? []).flatMap((name) =>
    [...(view.list!.columns.includes(name) ? [] : ["it is not among the list's columns"]), ...editableErrors(name, model, view.fields[name])].map((error) => `editable field "${name}": ${error}`),
  )

// A gallery shows the record's own file field first, then its photos, which load as a card's do.
const galleryErrors = (item: GalleryModel, resource: string, model: ResourceModel, models: Record<string, ResourceModel>) => {
  const image = item.image === undefined ? undefined : model.fields[item.image]
  return [
    ...(image && image.type !== 'file' ? [`"${item.image}" is not a file field`] : []),
    ...(item.photos ? cardPhotosErrors(item.photos, resource, models).map((error) => `photos: ${error}`) : []),
  ]
}

// A record condition on a section, related table, sidebar or tab names fields the record has and resources the app has.
const conditionErrors = (view: ViewModel, models: Record<string, ResourceModel>) =>
  [...layoutItems(view.layout), ...view.layout.filter((item) => item.kind === 'tab')].flatMap((item) => {
    if (item.kind !== 'section' && item.kind !== 'sidebar' && item.kind !== 'related' && item.kind !== 'tab') return []
    if (!isRecordCondition(item.when)) return []
    const place = item.kind === 'sidebar' ? 'sidebar' : `${item.kind} "${item.title}"`
    return conditionProblems(item.when, view.resource, models).map((error) => `${place}: ${error}`)
  })

// Each tab opens at an address of its own: two that a parameter and value, or a title, open alike would be one
const tabAddressErrors = (view: ViewModel) => {
  const addresses = view.layout.flatMap((item) => (item.kind === 'tab' ? [{ title: item.title, at: item.param === undefined ? `tab=${item.title}` : `${item.param}=${item.value ?? item.title}` }] : []))
  return addresses.flatMap(({ title, at }, index) => (addresses.findIndex((other) => other.at === at) < index ? [`tab "${title}" opens at ?${at}, as another tab does`] : []))
}

// The list of the records a relation points at asks for them by their key, so it must be a single column.
const listOfErrors = (model: ResourceModel, name: string, models: Record<string, ResourceModel>) => {
  const target = models[model.fields[name]?.relation?.resource ?? '']
  if (!target) return [`"${name}" points at no resource of the app`]
  return target.primaryKey.length === 1 ? [] : [`${target.name} has a composite key, so its records cannot be listed by key`]
}

/** Checks one view against the app's complete models, views and pages. */
export const viewProblems = (view: ViewModel, model: ResourceModel, { models, views, pageNames, createPages }: {
  models: Record<string, ResourceModel>
  views: readonly ViewModel[]
  pageNames: ReadonlySet<string>
  createPages: ReadonlySet<string>
}) => {
  const related = [
    ...layoutItems(view.layout).flatMap((item) => (item.kind === 'related' ? [...relatedSectionErrors(item, view.resource, models), ...relatedActionErrors(item, views), ...relatedButtonErrors(item, models, pageNames, createPages)].map((error) => `related "${item.title}": ${error}`) : [])),
    ...relatedColumnsErrors(view, model, models),
    ...(layoutItems(view.layout).filter((item) => item.kind === 'related' && item.lines).length > 1 ? ['only one related section holds the lines'] : []),
  ]
  const photos = [
    ...(view.list?.displays ?? []).flatMap((display) =>
      display.kind === 'cards' && display.photos ? cardPhotosErrors(display.photos, view.resource, models).map((error) => `display "${display.name}" photos: ${error}`) : [],
    ),
    ...sharedPhotosErrors(view),
    ...layoutItems(view.layout).flatMap((item) => (item.kind === 'gallery' ? galleryErrors(item, view.resource, model, models).map((error) => `gallery "${item.title}": ${error}`) : [])),
  ]
  const favorites = (view.list?.displays ?? []).flatMap((display) =>
    display.kind === 'cards' && display.favorite
      ? [...cardFavoriteErrors(display.favorite, view.resource, models), ...favoriteOwnerErrors(display.favorite, models)].map((error) => `display "${display.name}" favorite: ${error}`)
      : [],
  )
  const listOf = view.listOf === undefined ? [] : listOfErrors(model, view.listOf, models).map((error) => `listOf: ${error}`)
  const searches = [
    ...(view.saveSearch ? saveSearchErrors(view.saveSearch, view.resource, models, views).map((error) => `saveSearch: ${error}`) : []),
    ...(view.searchesOf ? searchesOfErrors(view.searchesOf, view.resource, models).map((error) => `searchesOf: ${error}`) : []),
  ]
  const maps = [
    ...layoutItems(view.layout).flatMap((item) => (item.kind === 'map' ? mapErrors(item, model).map((error) => `map "${item.title}": ${error}`) : [])),
    ...(view.list?.displays ?? []).flatMap((display) => (display.kind === 'map' ? mapDisplayErrors(display, model).map((error) => `display "${display.name}": ${error}`) : [])),
  ]
  const boards = (view.list?.displays ?? []).flatMap((display) => (display.kind === 'board' ? boardErrors(display, model, view.list?.drag?.board).map((error) => `display "${display.name}": ${error}`) : []))
  const calendars = (view.list?.displays ?? []).flatMap((display) => (display.kind === 'calendar' || display.kind === 'timeline' ? datesErrors(display, model).map((error) => `display "${display.name}": ${error}`) : []))
  const chart = [
    ...(view.chart ? chartErrors(view.chart, model).map((error) => `chart: ${error}`) : []),
    ...layoutItems(view.layout).flatMap((item) => (item.kind === 'chart' ? recordChartErrors(item, view.resource, models).map((error) => `chart "${item.title}": ${error}`) : [])),
    ...layoutItems(view.layout).flatMap((item) => (item.kind === 'trend' ? recordTrendErrors(item, view.resource, models).map((error) => `trend "${item.title}": ${error}`) : [])),
  ]
  const history = model.history ? [] : layoutItems(view.layout).flatMap((item) => (item.kind === 'history' ? [`history "${item.title}" needs .history() on resource "${view.resource}"`] : []))
  const conversations = layoutItems(view.layout).flatMap((item) => {
    if (item.kind === 'thread') return threadSectionErrors(item, view.resource, models).map((error) => `thread "${item.title}": ${error}`)
    if (item.kind === 'composer') return composerSectionErrors(item, view.resource, models).map((error) => `composer of ${item.resource}: ${error}`)
    return []
  })
  const conversation = view.record && 'conversation' in view.record ? view.record.conversation : undefined
  const cardActions = conversation?.cards ? relatedActionErrors(conversation.cards, views).map((error) => `cards: ${error}`) : []
  const page = conversation ? [...conversationPageErrors(conversation, view.resource, models), ...cardActions].map((error) => `record conversation of ${conversation.resource}: ${error}`) : []
  const comments = model.comments ? [] : layoutItems(view.layout).flatMap((item) => (item.kind === 'comments' ? [`comments "${item.title}" needs .comments() on resource "${view.resource}"`] : []))
  return [...sensitiveErrors(view, model), ...readerTitleErrors(view, model), ...unknownFieldErrors(view, model), ...valueLabelErrors(view, model), ...valueDescriptionErrors(view, model), ...valueColorErrors(view, model), ...waitingValueErrors(view, model), ...textHintErrors(view, model), ...markupErrors(view), ...linkTextErrors(view, model), ...notOnCreateErrors(view, model), ...numberHintErrors(view, model), ...listEditErrors(view, model), ...widgetErrors(view, model), ...related, ...conditionErrors(view, models), ...tabAddressErrors(view), ...photos, ...favorites, ...listOf, ...searches, ...maps, ...history, ...comments, ...conversations, ...page, ...boards, ...calendars, ...chart, ...linkErrors(view, model, models, pageNames, createPages), ...opensErrors(view, model, models, pageNames, createPages), ...aiActionErrors(view, model), ...createActionErrors(view, model, models), ...updateNowErrors(view, model), ...iconFormatErrors(view, model), ...relationChoicesErrors(view, model, models), ...scanErrors(view, model, models), ...fileSiblingsErrors(view, model), ...actionWhenErrors(view, model), ...inputErrors(view, model, models), ...createErrors(view, pageNames)]
}

/**
 * Fails at startup when a view uses a sensitive field where it would show empty, a display or custom section names a
 * field the resource does not have, labels or colours values its enum does not have, shows a field with a field type that
 * is no built-in one or does not show it,
 * edits a list column in its cell that is not a field with an editor of one line the API may write,
 * has a section, related section or sidebar whose `when` condition names what the app does not have, a related section or related list column, more than one related section of lines, a cards display's or gallery's photos or a cards display's favorite button, a `listOf`, a "Save search" button or a
 * `searchesOf` that do not fit the resources, cards
 * displays of one list that name different photos, a chart per value that cannot group or add up its fields, a chart of related records or a conversation that does not fit them, a map that cannot show the
 * record's position or a map display that cannot find the records in its view, a board whose columns are no filterable enum, a calendar or timeline whose dates are no filterable date or timestamp fields, a link to an address the app does not have, a resource whose records stand in for another's, an action whose `when` reads what the record does not have, an AI action that cannot write its field, action inputs that do not fit, or a create page that is not one of `pages`.
 */
export const checkViews = (registry: Registry, views: ViewModel[], pages: readonly string[] = []) => {
  const models = Object.fromEntries(registry.entries.map((entry) => [entry.name, withLookups(entry.model)]))
  const context = { models, views, pageNames: new Set(pages), createPages: new Set(views.filter((view) => view.create).map((view) => view.resource)) }
  // A named list is checked as a view of its own, without the record page, which the view's own check covers
  const problems = views.flatMap((view) => {
    const model = models[view.resource]
    if (!model) return []
    return [
      ...[...viewProblems(view, model, context), ...standInErrors(view, model)].map((problem) => `View "${view.resource}": ${problem}`),
      ...(view.lists ?? []).flatMap((named) => viewProblems({ ...viewOfList(view, named.name)!, layout: [], actions: [] }, model, context).map((problem) => `View "${view.resource}" list "${named.name}": ${problem}`)),
    ]
  })
  if (problems.length > 0) throw new Error(`The views do not match the resources:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
}
