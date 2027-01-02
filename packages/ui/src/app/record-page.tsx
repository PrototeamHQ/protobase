import { Check } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useEffect, useId, useMemo, useState, type ReactElement } from 'react'
import { isApiError } from '@protobase/client'
import { defaultRecordPage, type LayoutNode } from '@protobase/layout'
import { type LayoutItemModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { usePauseFocusRefresh } from '../data/focus-refresh'
import { keys } from '../data/query-keys'
import { useOpenedRecord, type LiveRecord } from '../data/use-record'
import { displayValue, valueTitle } from '../live/display-value'
import { fromDraft, isEditable, isRequiredOnEdit, toDraft } from '../live/field-values'
import { auditField } from '../live/audit-fields'
import { humanize } from '../live/naming'
import { formValueOf } from './relation-choices'
import { useRecordTitle } from './titles/record-titles'
import { Button, buttonClass } from '../primitives/button'
import { Skeleton } from '../primitives/skeleton'
import { cn } from '../lib/cn'
import { Field, GroupSection, KeyFacts, MetadataCard, RecordHeader, RecordTabs, recordTabId, Section, SpecTable } from '../record-view'
import { ErrorBanner } from './error-banner'
import { ConversationPage } from './conversation-page/conversation-page'
import { FrameRecordPage } from './frames/frame-record-page'
import { RecordFocusPage } from './focus/record-focus-page'
import { openedAddress } from './opened-address'
import { RecordOpens } from './record-opens'
import { MapSection } from './map/map-section'
import { RecordChartSection } from './record-chart/record-chart-section'
import { RecordTrendSection } from './record-trend/record-trend-section'
import { RecordActions } from './pages/record-actions'
import { RootRecordScope, type LayoutRecord } from './pages/record-scope'
import { FieldEditor, showsValue } from './field-editor'
import { groupOpen, toggledOpen } from './group-open'
import { attentionTab, goneTab, shownTab, splitTabs, tabAt, type TabAt } from './record-tabs'
import { isWideField, shownWidget } from './field-types/shown-widget'
import { builtInFields } from './field-types/built-in-fields'
import { WidgetPart } from './field-types/widget-part'
import { Notice, useAdminMeta, usePermissions } from './meta-gate'
import { can, fieldAccess } from './permissions'
import { useRestore } from './delete/use-restore'
import { useAuth } from '../auth'
import { inApp } from '../app-shell/breadcrumb'
import { draftStorageKey } from './draft-storage'
import { useRecordLines } from './use-record-lines'
import { useDeleteFlow } from './delete/use-delete-flow'
import { useNavigationGuard } from './router'
import { AppLink, useAppAddress } from './use-app-address'
import { FieldValue } from './pages/field-value'
import { GallerySection } from './gallery/gallery-section'
import { HistorySection } from './history/history-section'
import { CommentsSection } from './comments/comments-section'
import { filledFields } from './filled-fields'
import { namedIcon } from './named-icon'
import { fieldHelp, helpShown, recordShown, whenShown } from './record-mode/record-mode'
import { useShownLayout } from './record-mode/use-shown-layout'
import { useRecordEditor } from './use-record-editor'
import { useRecordElsewhere } from './use-record-elsewhere'
import { fieldMessage } from './field-errors'
import { useFocusFirstInvalid } from './use-focus-first-invalid'
import { useRelatedRecords } from './use-related-records'
import { IncomingCard } from './incoming-card'
import { isChosen, keyValue } from './create/create-values'
import { RecordFormProvider, type FieldShown, type RecordForm } from './create/record-form'
import { isAnswer } from './state/form-state-store'
import { RelatedSection } from './related-section'
import { relatedValue } from './related-value'
import { GroupCount } from './group-count'
import { ValueBadge } from './value-badge'
import { titleBadgeField } from './read-values/title-badge'
import { useClient } from '../data/api-provider'
import { markdownExcerpt } from '../markdown/markdown-excerpt'
import { ThreadSection } from './conversation/thread-section'
import { StashSectionProvider } from './page-form/stashed-answers'
import { RecordBlocks } from './pages/record-blocks'
import { isMarkdown } from '../markdown/markdown-hint'
import { htmlExcerpt } from '../html/html-text'
import { isHtml } from '../html/html-hint'
import { ContactLink } from '../live/contact-link'
import { linkTextOf } from '../live/link-text'
import { jsonSummary } from '../live/json-summary'
import { contactFormat } from '../live/contact-links'
import { text as appText } from './messages'
import { text } from './record-messages'
import { useSyncedForm } from './sync/use-synced-form'
import { layoutFor } from './record-layout'
import { useRecordPageReads } from './record-reads/use-record-page-reads'
import { mainReads } from './record-page-blocks/main-reads'
import { ChangeHostProvider } from './change-rules/change-host'
import { RecordPageScope, type RecordPageValue } from './record-page-blocks/record-page-context'
import { RenderNode } from './pages/render-node'
import { RecordSkeleton } from './record-skeleton'
import { ComposerSection, RecordLines } from './record-sections'
import { FileViewerPage, viewedField } from './file-viewers/file-viewer-page'
import { DocumentPage } from './file-viewers/document-page'
import { viewedDocument } from './file-viewers/viewed-document'
import { PageStateStores } from './state/page-state'

/**
 * A record's page. The state its blocks read, `@action`, `@read` and `@dialog`, is held around the whole page, so the
 * actions of its rail and the dialogs they open report there too.
 */
export const RecordPage = (props: { resource: string; recordKey: string }) => (
  <PageStateStores>
    <RecordPageContent {...props} />
  </PageStateStores>
)

const RecordPageContent = ({ resource, recordKey }: { resource: string; recordKey: string }) => {
  const { resources, views, documents } = useAdminMeta()
  const { address } = useAppAddress()
  const model = resources[resource]
  const record = useOpenedRecord(resource, recordKey)
  // The standard page's related sections, history and comments read in one wave with the record, unless the address
  // opens a file or a document, or the view's record page is another
  const at = address?.kind === 'record' ? address : undefined
  const standardPage = at?.file === undefined && at?.document === undefined && (at?.standard === true || (views[resource]?.record === undefined && views[resource]?.recordOpens === undefined))
  useRecordPageReads(standardPage ? model : undefined, { recordKey, ...(at?.tab !== undefined && { tab: at.tab }), ...(at?.params && { params: at.params }), ...(at?.open && { open: at.open }) })
  if (!model) return <Notice title={appText('notFound')}>{appText('noResource', { name: resource })}</Notice>
  if (record.isPending) return <RecordSkeleton />
  if (record.error) return <div className="p-8">{isApiError(record.error) && record.error.status === 404 ? <RecordNotFound model={model} recordKey={recordKey} /> : <ErrorBanner title={text('couldNotLoad')} error={record.error} />}</div>
  // A record opened from a list shows that row's fields until it has loaded; the loaded record draws the page anew, so
  // its form starts from the whole record
  const standard = <LoadedRecord key={record.isPlaceholderData ? 'preview' : 'loaded'} model={model} recordKey={recordKey} stored={record.data} preview={record.isPlaceholderData} />
  // A file the address opens shows in the viewer for its type, once the whole record has its link
  const loaded = address?.kind === 'record' && !record.isPlaceholderData ? address : undefined
  const opened = loaded?.file === undefined ? undefined : viewedField(model, record.data.record, loaded.file, views[resource]?.fields[loaded.file])
  const document = loaded?.document === undefined ? undefined : viewedDocument(documents?.[resource] ?? [], record.data.record, loaded.document)
  // Back leads to the page whose file links open viewers: the standard page, also on a view whose record page is another
  const ownPage = views[resource]?.recordOpens !== undefined || views[resource]?.record !== undefined
  const back = { kind: 'record' as const, resource, key: recordKey, ...(ownPage && { standard: true as const }) }
  if (opened) return <FileViewerPage key={opened.file.uri} model={model} record={record.data.record} viewed={opened} back={back} />
  if (document) return <DocumentPage key={document.name} model={model} recordKey={recordKey} record={record.data.record} document={document} back={back} />
  const standardAsked = address?.kind === 'record' && address.standard === true
  const opens = views[resource]?.recordOpens
  if (opens && !standardAsked) {
    if (record.isPlaceholderData) return <RecordSkeleton />
    const to = openedAddress(opens, record.data.record, views[resource]?.recordOpensWhen)
    if (to) return <RecordOpens to={to} />
  }
  const page = views[resource]?.record
  if (!page || standardAsked) return standard
  // A focus page reads fields a list row may not have, so it waits for the whole record
  if (record.isPlaceholderData) return <RecordSkeleton />
  const { record: fields, etag, permissions } = record.data
  if ('conversation' in page) return <ConversationPage key={recordKey} page={page.conversation} scope={{ model, record: fields, key: recordKey, etag, permissions }} />
  if ('frame' in page) return <FrameRecordPage key={recordKey} page={page} scope={{ model, record: fields, key: recordKey, etag, permissions }} />
  return <RecordFocusPage model={model} recordKey={recordKey} stored={record.data} page={page} standard={standard} />
}

// A record the session's organization does not have may be in another of the person's organizations, which opens it
const RecordNotFound = ({ model, recordKey }: { model: ResourceModel; recordKey: string }) => {
  const elsewhere = useRecordElsewhere(model, recordKey)
  if (elsewhere.state === 'looking') return <RecordSkeleton />
  if (elsewhere.state === 'switching') return <Notice title={text('loading')}>{text('openingElsewhere')}</Notice>
  if (elsewhere.state === 'failed') return <ErrorBanner title={text('couldNotLoad')} error={elsewhere.error} />
  return <Notice title={appText('notFound')}>{text('noRecord')}</Notice>
}

type LoadedRecordProps = {
  model: ResourceModel
  recordKey: string
  stored: LiveRecord
  /** `stored` is what a list row knows of the record: its fields show as they will, the others as placeholders, and none takes input. */
  preview: boolean
}

// The record page's state, and the parts of the page its blocks place: what `LoadedRecord` holds for its tree
const useRecordPageState = ({ model, recordKey, stored, preview }: LoadedRecordProps): RecordPageValue => {
  const meta = useAdminMeta()
  // What the sites its blocks connect answered, by name, for as long as the page is open
  const [answers, setAnswers] = useState<Readonly<Record<string, unknown>>>({})
  const tabPanel = useId()
  const { address, go } = useAppAddress()
  const view = meta.views[model.name]
  const title = useRecordTitle()(model, view, stored.record, recordKey)
  const { state: auth } = useAuth()
  const lines = useRecordLines(model, recordKey)
  const editor = useRecordEditor({
    model,
    stored,
    recordKey,
    mode: view?.saveFeedback ?? 'toast',
    subject: title,
    // A draft kept from before waits for the whole record, which it was made to
    draftKey: !preview && auth.kind === 'signed-in' ? draftStorageKey(auth.user.id, model.name, recordKey) : undefined,
    lines: lines.draft,
  })
  const queryClient = useQueryClient()
  const client = useClient()
  const fieldsRef = useFocusFirstInvalid<HTMLDivElement>(editor.rejections)
  const permissions = usePermissions(model.name)
  const restore = useRestore(model)
  // An earlier version of the record, as a field type that keeps versions draws it, is only read
  const pastVersion = address?.kind === 'record' && address.version !== undefined
  const canUpdate = can(permissions, 'update') && stored.permissions?.update !== false && !pastVersion
  const atEdit = address?.kind === 'record' && address.edit === true
  // A record changed elsewhere, such as a filled-in form, has no form here; Edit leads there
  const elsewhere = view?.editOpens
  const { shown, offersEdit, editing } = elsewhere ? recordShown('read', canUpdate, false) : recordShown(view?.recordMode, canUpdate, atEdit)
  // Only the form leaves changes behind; on the read view a draft kept from before waits for Edit. A save under way
  // counts too, so leaving never cuts off a write and then restores the draft of a record that was saved.
  useNavigationGuard((editor.dirty && shown === 'form') || editor.saving)
  // Unsaved changes keep the version of the record they were made to, wherever the draft shows
  usePauseFocusRefresh(editor.dirty)
  const openGroups = address?.kind === 'record' ? address.open : undefined
  // The tab the address opens, by its title or a parameter the view names for it, with the page's other parameters
  const addressedTab: TabAt = address?.kind === 'record' ? { ...(address.tab && { tab: address.tab }), ...(address.params && { params: address.params }) } : {}
  // The standard page of a view whose record page is another, such as a conversation, stays the standard page as it changes
  const standard = address?.kind === 'record' && address.standard === true
  // The change a link opened stays with the record as it is read, for a history in another tab or a closed group
  const change = address?.kind === 'record' ? address.change : undefined
  const recordAt = (open: readonly string[] = [], edit = false, at: TabAt = {}) =>
    ({ kind: 'record' as const, resource: model.name, key: recordKey, ...(edit && { edit }), ...(open.length > 0 && { open }), ...at, ...(standard && { standard }), ...(change && !edit && { change }) })
  // Edit, Cancel and the save keep the groups the person opened and the tab they are on
  const readAddress = recordAt(openGroups, false, addressedTab)
  const editAddress = elsewhere ? openedAddress([elsewhere], stored.record) : recordAt(openGroups, true, addressedTab)
  // A form that Edit opened goes back to the record once saved, or when its changes are dropped
  const leavesForm = shown === 'form' && view?.recordMode !== undefined && view.recordMode !== 'edit'
  const canDelete = can(permissions, 'delete') && stored.permissions?.delete !== false
  const remove = useDeleteFlow({
    model,
    view,
    restore,
    onDeleted: () => go({ kind: 'list', resource: model.name }, { replace: true }),
    onReview: () => void queryClient.invalidateQueries({ queryKey: keys.record(model.name, recordKey) }),
  })
  const related = useRelatedRecords(model, meta.resources, meta.views, stored.record)
  const hint = (name: string) => view?.fields[name]
  const synced = useSyncedForm({
    model,
    recordKey,
    enabled: !preview && !pastVersion,
    editor,
    inForm: shown === 'form',
    mayEdit: (name) => canUpdate && isEditable(model.fields[name]!, hint(name)) && fieldAccess(stored.permissions, name) !== 'read',
    label: (name) => hint(name)?.label ?? humanize(name),
    show: (name, value) => displayValue(model.fields[name]!, value, hint(name)),
  })
  // A relation to a record of one key column is chosen on the form; the record's own key and its tenant are not
  const pickTarget = (name: string) => {
    const field = model.fields[name]
    const target = field?.relation ? meta.resources[field.relation.resource] : undefined
    if (!target || target.primaryKey.length !== 1 || name === model.tenant || model.primaryKey.includes(name)) return undefined
    return target
  }
  const picked = Object.values(model.fields).filter((field) => pickTarget(field.name))
  // The form names and links the record each relation points at now, chosen or stored
  const drafted = { ...stored.record, ...Object.fromEntries(picked.map((field) => [field.name, fromDraft(field, synced.value(field.name))])) }
  const chosen = useRelatedRecords(model, meta.resources, meta.views, drafted)
  const pick = (name: string, next: unknown) => {
    const target = pickTarget(name)
    if (!target || !isChosen(next)) return synced.change(name, next)
    // The picker knows the chosen record's name, so the form shows it without asking the server
    queryClient.setQueryData(keys.labels(target.name, [next.key]), [[next.key, next.label]])
    synced.change(name, keyValue(target, next.key))
  }
  const fieldTypes = builtInFields
  // The items and fields meant only for the form, or only for reading the record, show only there
  const scope = useMemo((): LayoutRecord => ({ model, record: stored.record, key: recordKey, etag: stored.etag, permissions: stored.permissions }), [model, stored, recordKey])
  const declared = layoutFor(model, view, shown === 'read')
  const layout = useShownLayout(declared, scope, editing, preview)
  const reads = useMemo(() => mainReads(layout), [layout])
  const { before, tabs, after } = splitTabs(layout)
  const tab = shownTab(tabs, addressedTab)
  // A tab the address names that is no longer there, such as a deleted branch or one whose condition fails, is said
  // over the first tab, in the words of the tabs the view declares
  const gone = goneTab(splitTabs(declared).tabs, tabs, addressedTab)
  const needsAttention = (name: string) => editing && (editor.errors[name] !== undefined || editor.conflicts[name] !== undefined)
  const showsInGroup = (name: string) => needsAttention(name) || synced.waits(name)
  // A turned-down save moves to the first tab that holds a field to put right, where the form then focuses it
  useEffect(() => {
    if (editor.rejections === 0) return
    const target = attentionTab(tabs, tab, needsAttention)
    if (target) go(recordAt(openGroups, atEdit, tabAt(tabs, target, addressedTab)), { replace: true })
  }, [editor.rejections])
  const sidebarFields = layout.flatMap((item) => (item.kind === 'sidebar' ? item.fields : []))
  const updatedAt = auditField(model, 'updated')
  // A write-only field has no value to show, so it is on the form only
  const visible = (name: string) => fieldAccess(stored.permissions, name) !== 'hidden' && whenShown(hint(name)?.when, editing) && (shown === 'form' || !model.fields[name]?.writeOnly)
  const known = (name: string) => !preview || Object.hasOwn(stored.record, name)
  const badgeField = titleBadgeField(model, view, stored.record, sidebarFields, visible)
  const badge = badgeField && (
    <ValueBadge value={stored.record[badgeField]} hints={hint(badgeField)}>
      <span className="sr-only">{hint(badgeField)?.label ?? humanize(badgeField)}: </span>
      {displayValue(model.fields[badgeField]!, stored.record[badgeField], hint(badgeField))}
    </ValueBadge>
  )

  const fieldView = (name: string, own: FieldShown = {}) => {
    const field = model.fields[name]
    const access = fieldAccess(stored.permissions, name)
    if (!field || access === 'hidden') return null
    const conflict = editor.conflicts[name]
    const target = pickTarget(name)
    const label = own.label ?? hint(name)?.label ?? humanize(name)
    const problem = editor.errors[name]
    const locked = shown !== 'form' || access === 'read'
    return (
      <Field
        // A revealed sensitive value is forgotten when the record changes
        key={field.sensitive ? `${name}:${stored.etag}` : name}
        name={name}
        label={label}
        required={shown === 'form' && access !== 'read' && isRequiredOnEdit(field)}
        help={own.help ?? fieldHelp(hint(name), view, editing)}
        error={problem && fieldMessage(field, label, problem)}
        mark={synced.mark(name)}
        wide={isWideField(fieldTypes, field, hint(name))}
        readOnly={showsValue(field, hint(name), locked, Boolean(target))}
        conflict={
          conflict === undefined
            ? undefined
            : { user: { name: text('someoneElse') }, ago: text('justNow'), theirValue: conflict || '—', onKeepMine: () => editor.keepMine(name), onUseTheirs: () => editor.useTheirs(name) }
        }
      >
        {known(name) ? (
          <FieldEditor
            field={field}
            hints={hint(name)}
            value={synced.value(name)}
            stored={stored.record[name]}
            relationLabel={chosen.labels[name]}
            relationTo={chosen.addresses[name]}
            relationPicker={target && { target, view: meta.views[target.name], form: formValueOf(model, synced.value) }}
            locked={locked}
            invalid={Boolean(editor.errors[name])}
            reveal={field.sensitive && !field.writeOnly ? () => client.reveal(model.name, recordKey, name) : undefined}
            resource={model.name}
            record={stored.record}
            linkText={hint(name)?.format === 'url' ? linkTextOf(model, view, name, stored.record, related.labels) : undefined}
            {...(own.control && { control: own.control })}
            onChange={(next) => pick(name, next)}
          />
        ) : (
          <Skeleton className="h-9" />
        )}
      </Field>
    )
  }

  // The read view's row of a field: its value as the record page shows values, a sensitive one masked with its eye
  const readRow = (name: string) => {
    const field = model.fields[name]!
    const value = !known(name) ? (
      <Skeleton className="h-4 w-32" />
    ) : field.sensitive ? (
      <FieldEditor field={field} hints={hint(name)} value="" stored={stored.record[name]} locked reveal={() => client.reveal(model.name, recordKey, name)} resource={model.name} onChange={(next) => editor.change(name, next)} />
    ) : (
      <FieldValue model={model} field={field} value={stored.record[name]} relationLabel={related.labels[name]} record={stored.record} relationLabels={related.labels} />
    )
    return { label: hint(name)?.label ?? humanize(name), mark: synced.mark(name), help: fieldHelp(hint(name), view, editing), wide: isWideField(fieldTypes, field, hint(name)), value }
  }

  // The sidebar's fields are one Summary card, where the first sidebar stands among the sidebar's block trees and maps
  const firstSidebar = layout.findIndex((item) => item.kind === 'sidebar')
  const summary = (
    <MetadataCard
      title={text('summary')}
      rows={sidebarFields.flatMap((name) => {
        const field = model.fields[name]
        if (!field || !visible(name)) return []
        if (!known(name)) return [{ label: hint(name)?.label ?? humanize(name), value: <Skeleton className="h-4 w-24" /> }]
        const value = stored.record[name]
        const markdown = isMarkdown(field, hint(name)) && typeof value === 'string' && value !== ''
        const html = isHtml(field, hint(name)) && typeof value === 'string' && value !== ''
        // A sidebar value stays on one line, so markdown and HTML show as their plain-text excerpt and JSON as its summary, like a list cell
        const json = field.type === 'json' && value !== null && value !== undefined
        const text = markdown ? markdownExcerpt(value) : html ? htmlExcerpt(value) : json ? jsonSummary(value) : displayValue(field, value, hint(name))
        const contact = field.type === 'text' && typeof value === 'string' && value !== '' ? contactFormat(hint(name)) : undefined
        const builtIn = field.type === 'enum' ? <ValueBadge value={value} hints={hint(name)}>{text}</ValueBadge> : contact ? <ContactLink format={contact} value={text} label={linkTextOf(model, view, name, stored.record, related.labels)} /> : <span title={valueTitle(field, value, undefined, hint(name))}>{text}</span>
        const shown = shownWidget(fieldTypes, field, hint(name))
        return [{ label: hint(name)?.label ?? humanize(name), mark: synced.mark(name), title: text, value: shown ? <WidgetPart shown={shown} part="display" field={field} value={stored.record[name]} fallback={builtIn} /> : builtIn }]
      })}
    />
  )

  const save = () => synced.save(() => leavesForm && go(readAddress, { replace: true }))

  // The record's form, which a `FieldInput` in the page's blocks draws a field of: its value, and its editor while the
  // record is edited. A connected site's answer is `@data.<name>` for the blocks; a file's and a site's answers fill
  // only a create page's form, which alone takes a FileInput.
  const notOnRecordPage = () => {
    throw new Error('A record page takes no FileInput, and a site it connects fills no field: only a create page does')
  }
  const recordForm: RecordForm = {
    // The record with what is typed into it: the relations chosen, and each field the form edits as the value it stands for
    values: { ...drafted, ...Object.fromEntries(Object.values(model.fields).flatMap((field) => (isEditable(field, hint(field.name)) ? [[field.name, fromDraft(field, synced.value(field.name))]] : []))) },
    data: answers,
    refused: new Set(Object.keys(editor.errors)),
    input: fieldView,
    answered: (name, answer) => setAnswers((current) => ({ ...current, [name]: answer })),
    fill: notOnRecordPage,
  }
  // What `@form.<state>` reads while the record is edited: a field the server refused, a change not saved, its save
  const editable = Object.values(model.fields).filter((field) => isEditable(field, hint(field.name)))
  recordForm.state = {
    filled: true,
    answered: editable.every((field) => isAnswer(recordForm.values[field.name])),
    valid: Object.keys(editor.errors).length === 0,
    dirty: synced.dirty,
    sending: synced.saving,
    failed: Object.keys(editor.errors).length > 0,
    sent: editor.phase === 'saved',
    errors: Object.fromEntries(Object.entries(editor.errors).map(([name, error]) => [name, typeof error === 'string' ? error : String((error as { message?: unknown }).message ?? '')])),
    has: Object.fromEntries(editable.map((field) => [field.name, isAnswer(recordForm.values[field.name])])),
  }

  // Edit and Delete are actions like the view's own, in the rail; Save leads the sidebar, above them
  const startDelete = canDelete ? () => void remove.start({ key: recordKey, title, etag: stored.etag, snapshot: stored.record }) : undefined
  const formControls = shown === 'form' && (
    <>
      <Button variant="primary" className="max-md:min-h-11 max-md:flex-1 md:w-full" loading={synced.saving} disabled={!synced.dirty && editor.phase !== 'saved'} onClick={() => void save()}>
        {editor.phase === 'saved' && <Check className="size-4" />}
        {editor.phase === 'saved' ? text('saved') : text('save')}
      </Button>
      {leavesForm && (
        // Cancel drops the changes when it leaves the form here, not when it opens the record in another tab
        <AppLink to={readAddress} className={cn(buttonClass(), 'max-md:min-h-11 md:w-full')} onClick={(event) => inApp(event) && synced.discard()}>
          {text('cancel')}
        </AppLink>
      )}
      {synced.dirty && <span className="text-xs text-muted-foreground max-md:order-first">{text('unsavedChanges')}</span>}
    </>
  )

  // The main column's items; a group renders its sections and related tables through the same code
  // `list` names the list its items stand in, so a block section is told from one at the same place in another
  const mainItemsOf = (list: string, items: readonly LayoutItemModel[]) => items.flatMap((item, index) => mainItem(item, index, `${list}${index}`))
  const mainItem = (item: LayoutItemModel, index: number, place: string): ReactElement[] => {
    if (item.kind === 'group') {
      const children = mainItemsOf(`${place}.`, item.items)
      if (children.length === 0) return []
      const open = groupOpen(item, openGroups, showsInGroup)
      const toggle = item.collapsed ? recordAt(toggledOpen(openGroups, item.title), atEdit, addressedTab) : undefined
      // The count covers the related tables the page draws, closed or open
      const counted = item.items.flatMap((inner) => (inner.kind === 'related' && (inner.from === undefined || known(inner.from)) ? [{ item: inner, value: relatedValue(inner, stored.record, recordKey) }] : []))
      const count = item.count ? <GroupCount sections={counted} /> : undefined
      return [<GroupSection key={`group:${item.title}`} title={item.title} help={item.help} count={count} open={open} toggle={toggle}>{children}</GroupSection>]
    }
    if (item.kind === 'related' && item.lines) {
      // The lines load on their own, and only once the record has
      if (!lines.model || !lines.item || preview) return []
      return [<RecordLines key={`lines:${item.title}`} lines={{ ...lines, model: lines.model, item: lines.item }} editable={shown === 'form'} saving={editor.saving} />]
    }
    if (item.kind === 'related') {
      if (item.from !== undefined && !known(item.from)) return []
      return [<RelatedSection key={`related:${item.title}`} item={item} value={relatedValue(item, stored.record, recordKey)} owner={model.name} />]
    }
    if (item.kind === 'chart') return [<RecordChartSection key={`chart:${index}`} item={item} recordKey={recordKey} />]
    if (item.kind === 'trend') return [<RecordTrendSection key={`trend:${index}`} item={item} recordKey={recordKey} />]
    // Maps, photos and block trees read fields a list row may not have, so they wait for the record
    if (preview && (item.kind === 'map' || item.kind === 'gallery' || item.kind === 'blocks')) return []
    if (item.kind === 'map') return item.sidebar ? [] : [<MapSection key={`map:${index}`} item={item} record={stored.record} />]
    if (item.kind === 'gallery') return [<GallerySection key={`gallery:${index}`} item={item} record={stored.record} recordKey={recordKey} />]
    if (item.kind === 'history') return [<HistorySection key={`history:${index}`} item={item} model={model} view={view} recordKey={recordKey} etag={stored.etag} {...(change && { change })} />]
    if (item.kind === 'thread') return [<ThreadSection key={`thread:${index}`} item={item} scope={scope} />]
    if (item.kind === 'blocks') return [<StashSectionProvider key={`blocks:${index}`} value={place}><RecordBlocks item={item} scope={scope} /></StashSectionProvider>]
    // Writing waits for the record, so a message never goes out from the preview
    if (item.kind === 'composer') return preview ? [] : [<ComposerSection key={`composer:${index}`} item={item} owner={model} recordKey={recordKey} />]
    if (item.kind === 'comments') return [<CommentsSection key={`comments:${index}`} item={item} resource={model.name} recordKey={recordKey} canWrite={auth.kind !== 'visitor'} />]
    if (item.kind !== 'section') return []
    // A section whose fields are all hidden from this user would be a lone heading, as would key facts all empty
    const visibleFields = item.fields.filter((name) => model.fields[name] && visible(name))
    const facts = shown === 'read' && item.presentation === 'facts'
    const fields = facts ? filledFields(stored.record, visibleFields) : visibleFields
    if (fields.length === 0) return []
    return [
      <Section key={item.title} title={item.title} help={helpShown(item.helpWhen, view, editing) ? item.help : undefined}>
        {facts ? (
          // A boolean the view shows as an icon draws that icon in its value, so not again above it
          <KeyFacts
            facts={fields.map((name) => {
              const { label, value, mark } = readRow(name)
              return { label, value, mark, icon: hint(name)?.format === 'icon' ? undefined : namedIcon(hint(name)?.icon) }
            })}
          />
        ) : shown === 'read' ? (
          <SpecTable rows={fields.map(readRow)} />
        ) : (
          <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">{fields.map((name) => fieldView(name))}</div>
        )}
      </Section>,
    ]
  }

  // A sidebar map, in its place among the sidebar's items
  const sidebarCard = (item: LayoutItemModel, index: number): ReactElement | null => (item.kind === 'map' ? <MapSection key={`map:${index}`} item={item} record={stored.record} /> : null)

  const timestamps = (
    // The record's timestamps, but for those the Summary shows already
    <MetadataCard
      title={text('details')}
      rows={[auditField(model, 'created'), updatedAt].flatMap((name) => {
        const field = name ? model.fields[name] : undefined
        if (!name || !field || !visible(name) || sidebarFields.includes(name)) return []
        return [{ label: hint(name)?.label ?? humanize(name), value: known(name) ? <span title={valueTitle(field, stored.record[name], undefined, hint(name))}>{displayValue(field, stored.record[name], hint(name))}</span> : <Skeleton className="h-4 w-24" /> }]
      })}
    />
  )

  return {
    fieldsRef,
    preview,
    dialogs: remove.dialogs,
    width: view?.recordWidth,
    formControls,
    title: <RecordHeader title={title} badge={badge} />,
    notices: (
      <>
        {editor.message && <div className="mt-4"><ErrorBanner title={text('notSaved')} error={new Error(editor.message)} /></div>}
        {synced.notices}
        {editor.linesConflict && (
          <div className="mt-4">
            <ErrorBanner title={text('linesChanged')} error={new Error(text('linesReloaded'))} />
          </div>
        )}
        {shown !== 'form' && offersEdit && editAddress && editor.dirty && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border bg-surface px-3 py-2" role="status">
            <span>{text('unsavedKept')}</span>
            <span className="flex gap-2">
              <AppLink to={editAddress} className={buttonClass({ size: 'sm' })}>{text('continueEditing')}</AppLink>
              <Button size="sm" onClick={synced.discard}>{text('discard')}</Button>
            </span>
          </div>
        )}
        {shown === 'form' && editor.restored && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border bg-surface px-3 py-2" role="status">
            <span>{text('unsavedRestored')}</span>
            <span className="flex gap-2">
              <Button size="sm" onClick={editor.dismissRestored}>{text('keep')}</Button>
              <Button size="sm" onClick={synced.discard}>{text('discard')}</Button>
            </span>
          </div>
        )}
      </>
    ),
    main: (
      <>
        {mainItemsOf('before.', before)}
        {tab && gone !== undefined && (
          <p role="status" className="rounded-md border bg-surface px-3 py-2 text-body">
            {gone}
          </p>
        )}
        {tab && (
          <RecordTabs {...(view?.tabStrip && { strip: view.tabStrip })} panel={tabPanel} tabs={tabs.map((each) => ({ title: each.title, to: recordAt(openGroups, atEdit, tabAt(tabs, each, addressedTab)), current: each === tab }))} />
        )}
        {tab && (
          <div key={`tab:${tab.title}`} id={tabPanel} role="tabpanel" aria-labelledby={recordTabId(tabPanel, tabs.indexOf(tab))} className="divide-y divide-border">
            {mainItemsOf(`tab:${tab.title}.`, tab.items)}
          </div>
        )}
        {mainItemsOf('after.', after)}
      </>
    ),
    actions: !preview && <RecordActions model={model} stored={stored} recordKey={recordKey} edit={offersEdit ? editAddress : undefined} onDelete={startDelete} />,
    summary: (
      <>
        {firstSidebar === -1 && summary}
        {layout.map((item, index) => {
          if (item.kind === 'map' && item.sidebar && !preview) return sidebarCard(item, index)
          return index === firstSidebar ? <Fragment key="summary">{summary}</Fragment> : null
        })}
      </>
    ),
    timestamps,
    incoming: !preview && <IncomingCard model={model} recordKey={recordKey} layout={layout} />,
    form: recordForm,
    // A change rule's dialog sets the new value and its fields in the form, which Save sends; its calls run on no form's save
    changes: { model, record: recordForm.values, write: (drafts) => Object.entries(drafts).forEach(([name, value]) => pick(name, value)) },
    scope,
    mainReads: reads,
  }
}

/** The standard record page: its tree, as /meta serves it on the view, drawn around the record's state. */
const LoadedRecord = (props: LoadedRecordProps) => {
  const view = useAdminMeta().views[props.model.name]
  const tree = useMemo(() => (view?.recordPage as LayoutNode | undefined) ?? defaultRecordPage(), [view?.recordPage])
  const state = useRecordPageState(props)
  // The tree's own elements read the opened record as `@root`, as the server checked them against it
  return (
    <RecordFormProvider value={state.form}>
      <RecordPageScope value={state}>
        <RootRecordScope value={state.scope}>
          <ChangeHostProvider value={state.changes}>
            <RenderNode node={tree} />
          </ChangeHostProvider>
        </RootRecordScope>
      </RecordPageScope>
    </RecordFormProvider>
  )
}

