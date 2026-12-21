import { Fragment, useMemo, type ComponentType, type ReactNode } from 'react'
import { fillProps, withShownLines, formatMessage, inlineFieldTypes, isFrameNode, isInlineChild, isLayoutNode, pointerOf, scopeValue, type LayoutChild, type LayoutNode, type LayoutValue, type ReaderTexts } from '@protobase/layout'
import { fillText, unmarkFieldRefs, valueText } from '@protobase/schema/internal'
import { ActionBlock } from './blocks/action'
import type { BlockProps } from './blocks/block-props'
import { CallBlock } from './blocks/call'
import { CardBlock } from './blocks/card'
import { FocusActionsBlock } from './blocks/focus/focus-actions'
import { FocusNoticeBlock } from './blocks/focus/focus-notice'
import { FocusPageBlock } from './blocks/focus/focus-page'
import { FocusPanelBlock } from './blocks/focus/focus-panel'
import { FocusSlotBlock } from './blocks/focus/focus-slot'
import { InPlaceFormBlock } from './blocks/in-place-form'
import { SearchPickerBlock } from './blocks/search-picker'
import { ShownFileBlock } from './blocks/shown-file/shown-file'
import { BannerBlock } from './blocks/banner'
import { CodeBlockBlock, CopyButtonBlock } from './blocks/copy-blocks'
import { MenuBlock, MenuDividerBlock } from './blocks/menu'
import { ActionGroupBlock } from './blocks/action-group'
import { ProgressStepsBlock } from './blocks/progress-steps'
import { DataColumnBlock, DataTableBlock } from './blocks/data-table'
import { LogStreamBlock } from './blocks/log-stream'
import { RefreshBlock } from './blocks/refresh'
import { RevealBlock } from './blocks/reveal'
import { StepUpBlock } from './blocks/step-up'
import { CardRowBlock } from './blocks/card-row'
import { ChartBlock } from './blocks/chart'
import { TimelineBlock } from './blocks/timeline/timeline'
import { GraphBlock } from './blocks/graph/graph-block'
import { ComposerBlock } from './blocks/composer'
import { DetailsBlock, SummaryBlock } from './blocks/details'
import { DiffBlock } from './blocks/diff'
import { FieldBlock } from './blocks/field'
import { GridBlock } from './blocks/grid'
import { ImageBlock } from './blocks/image'
import { BooleanFieldBlock, ChipFieldBlock, DateFieldBlock, DateRangeFieldBlock, NumberFieldBlock, TextFieldBlock, UrlFieldBlock } from './blocks/inline-field'
import { LinkBlock } from './blocks/link'
import { ModalFormBlock } from './blocks/modal-form'
import { PageBlock } from './blocks/page-block'
import { ProgressBlock } from './blocks/progress'
import { cardBlocks, cardBlocksWithClasses } from '../displays/card-blocks'
import { listPageBlocks, listPageBlocksWithClasses } from '../list-page-blocks'
import { recordPageBlocks, recordPageBlocksWithClasses } from '../record-page-blocks'
import { RecordCardBlock } from './blocks/record-card'
import { RecordCardsBlock } from './blocks/record-cards'
import { RecordRowBlock } from './blocks/record-row'
import { SettingsBlock } from './blocks/settings'
import { ShowBlock } from './blocks/show'
import { MatchBlock, SwitchBlock } from './blocks/switch'
import { StatBlock } from './blocks/stat'
import { TableBlock } from './blocks/table'
import { TabBlock, TabsBlock } from './blocks/tabs'
import { ThreadBlock } from './blocks/thread'
import { BoxBlock, ColumnBlock, RowBlock, TextBlock } from './blocks/plain'
import { FieldItemsBlock } from './blocks/field-items'
import { RecordRepeaterBlock } from './blocks/record-repeater'
import { SelectInputBlock } from './blocks/select-input'
import { LinkedRecordsBlock } from './blocks/linked-records'
import { LinkedRecordBlock } from './blocks/linked-record'
import { RelatedListBlock } from './blocks/related-list'
import { UsersBlock } from '../../users/users-block'
import { ConnectedAccountsBlock } from '../../account/blocks/connected-accounts-block'
import { PersonalMailBlock } from '../../account/blocks/personal-mail-block'
import { ConnectedAppsBlock } from '../../account/blocks/connected-apps-block'
import { PersonalAccessTokensBlock } from '../../account/blocks/personal-access-tokens-block'
import { ConnectionsBlock } from '../../account/blocks/connections-block'
import { DeleteAccountBlock } from '../../account/blocks/delete-account-block'
import { AnalyticsConsentBlock } from '../../account/blocks/analytics-consent-block'
import { DevicesBlock } from '../../account/blocks/devices-block'
import { PasskeysBlock } from '../../account/blocks/passkeys-block'
import { PasswordBlock } from '../../account/blocks/password-block'
import { ProfileBlock } from '../../account/blocks/profile-block'
import { TwoFactorBlock } from '../../account/blocks/two-factor-block'
import { ComponentElement } from './component-reads'
import { useFrameSlots } from '../frames/frame-slots'
import { CustomBoundary } from './custom-boundary'
import { CustomChosen } from './custom-chosen'
import { CustomOrFallback } from './custom-or-fallback'
import { Problem } from './problem'
import { useProjectUi } from './project-ui'
import { usePageParamValues } from './page-params'
import { useScopeStack, valueScopeOf } from './record-scope'
import { text } from './messages'
import { useAppTexts, withPropTexts } from './app-texts'
import { DialogBlock } from '../dialogs/dialog-block'
import { ErrorsBlock } from '../dialogs/errors-block'
import { TreeRendererScope, useHasTreeRenderer, type TreeRenderer } from './tree-renderer'
import { useValueScope } from '../dialogs/form-scope'
import { PageStateStores } from '../state/page-state'
import { FunctionDataBlock } from '../dialogs/function-data-block'
import { ConnectBlock } from '../create/blocks/connect-block'
import { CreatePageBlock } from '../create/blocks/create-page-block'
import { FieldInputBlock } from '../create/blocks/field-input-block'
import { EditFieldBlock } from './blocks/edit-field'
import { FileInputBlock } from '../create/blocks/file-input-block'
import { CreateCountBlock } from '../create/blocks/create-count-block'
import { CloseBlock, OpenBlock } from './blocks/open-blocks'
import { AnswerAgainBlock, AnsweredBlock, FormBlock } from '../page-form/form-block'
import { ChoiceButtonBlock } from '../dialogs/choice-button-block'
import { FunctionCallBlock } from '../dialogs/function-call-block'
import { SectionBlock } from '../create/blocks/section-block'
import { StepBlock, StepsBlock } from '../create/blocks/steps-block'
import { ItemsInputBlock } from '../dialogs/items-input-block'
import { ChecklistBlock, ConfirmBlock, InputBlock, RecordInputBlock, SegmentedBlock, SelectBlock, TypedConfirmBlock } from '../dialogs/input-blocks'

const blocks: Record<string, ComponentType<BlockProps>> = {
  Page: PageBlock,
  Grid: GridBlock,
  Card: CardBlock,
  Stat: StatBlock,
  RecordCard: RecordCardBlock,
  Field: FieldBlock,
  Diff: DiffBlock,
  FocusPage: FocusPageBlock,
  FocusSlot: FocusSlotBlock,
  FocusActions: FocusActionsBlock,
  FocusNotice: FocusNoticeBlock,
  FocusPanel: FocusPanelBlock,
  SearchPicker: SearchPickerBlock,
  ShownFile: ShownFileBlock,
  InPlaceForm: InPlaceFormBlock,
  Call: CallBlock,
  CodeBlock: CodeBlockBlock,
  CopyButton: CopyButtonBlock,
  Menu: MenuBlock,
  MenuDivider: MenuDividerBlock,
  ActionGroup: ActionGroupBlock,
  ProgressSteps: ProgressStepsBlock,
  DataTable: DataTableBlock,
  DataColumn: DataColumnBlock,
  Banner: BannerBlock,
  Refresh: RefreshBlock,
  LogStream: LogStreamBlock,
  Reveal: RevealBlock,
  Open: OpenBlock,
  Close: CloseBlock,
  StepUp: StepUpBlock,
  Table: TableBlock,
  CardRow: CardRowBlock,
  RecordRow: RecordRowBlock,
  RecordCards: RecordCardsBlock,
  Chart: ChartBlock,
  Timeline: TimelineBlock,
  Graph: GraphBlock,
  Progress: ProgressBlock,
  Image: ImageBlock,
  ModalForm: ModalFormBlock,
  Thread: ThreadBlock,
  Composer: ComposerBlock,
  Action: ActionBlock,
  Show: ShowBlock,
  Switch: SwitchBlock,
  Match: MatchBlock,
  Link: LinkBlock,
  Settings: SettingsBlock,
  Tabs: TabsBlock,
  Tab: TabBlock,
  Users: UsersBlock,
  Profile: ProfileBlock,
  Password: PasswordBlock,
  Passkeys: PasskeysBlock,
  TwoFactor: TwoFactorBlock,
  ConnectedAccounts: ConnectedAccountsBlock,
  PersonalMail: PersonalMailBlock,
  Connections: ConnectionsBlock,
  Devices: DevicesBlock,
  ConnectedApps: ConnectedAppsBlock,
  PersonalAccessTokens: PersonalAccessTokensBlock,
  DeleteAccount: DeleteAccountBlock,
  AnalyticsConsent: AnalyticsConsentBlock,
  Box: BoxBlock,
  Row: RowBlock,
  Column: ColumnBlock,
  Text: TextBlock,
  RelatedList: RelatedListBlock,
  LinkedRecords: LinkedRecordsBlock,
  FieldItems: FieldItemsBlock,
  RecordRepeater: RecordRepeaterBlock,
  LinkedRecord: LinkedRecordBlock,
  SelectInput: SelectInputBlock,
  Details: DetailsBlock,
  Summary: SummaryBlock,
  TextField: TextFieldBlock,
  NumberField: NumberFieldBlock,
  DateField: DateFieldBlock,
  DateRangeField: DateRangeFieldBlock,
  BooleanField: BooleanFieldBlock,
  UrlField: UrlFieldBlock,
  ChipField: ChipFieldBlock,
  Dialog: DialogBlock,
  FunctionData: FunctionDataBlock,
  Input: InputBlock,
  Select: SelectBlock,
  Segmented: SegmentedBlock,
  TypedConfirm: TypedConfirmBlock,
  Checklist: ChecklistBlock,
  RecordInput: RecordInputBlock,
  Confirm: ConfirmBlock,
  ItemsInput: ItemsInputBlock,
  Errors: ErrorsBlock,
  ...cardBlocks,
  ...listPageBlocks,
  ...recordPageBlocks,
  CreatePage: CreatePageBlock,
  FieldInput: FieldInputBlock,
  EditField: EditFieldBlock,
  Section: SectionBlock,
  Steps: StepsBlock,
  Step: StepBlock,
  FileInput: FileInputBlock,
  CreateCount: CreateCountBlock,
  Form: FormBlock,
  Answered: AnsweredBlock,
  AnswerAgain: AnswerAgainBlock,
  FunctionCall: FunctionCallBlock,
  ChoiceButton: ChoiceButtonBlock,
  // What a create page shows once its records are made draws there, in place of the form, never inside it
  Created: () => null,
  Connect: ConnectBlock,
}

// The blocks that put their classes on an element of their own; the others draw none, or several, and get a <div> for them.
const ownClasses = new Set(['Page', 'Grid', 'Card', 'Stat', 'RecordCard', 'Field', 'Diff', 'Table', 'CardRow', 'RecordRow', 'RecordCards', 'Chart', 'Timeline', 'Graph', 'Progress', 'Image', 'Thread', 'Link', 'Tabs', 'Settings', 'Show', 'Switch', 'Action', 'Box', 'Row', 'Column', 'Text', 'LinkedRecord', 'SelectInput', 'Details', 'Summary', ...inlineFieldTypes, 'Dialog', 'FunctionData', 'Input', 'Select', 'Segmented', 'Errors', 'Section', 'Steps', 'FileInput', 'Connect', ...cardBlocksWithClasses, ...listPageBlocksWithClasses, ...recordPageBlocksWithClasses, 'FocusPage', 'FocusSlot', 'Call', 'CodeBlock', 'CopyButton', 'Menu', 'Banner', 'Refresh', 'LogStream', 'TypedConfirm', 'Checklist', 'Reveal', 'StepUp', 'ChoiceButton', 'EditField'])

/** A child and its place in the page's tree, the JSON Pointer its planned read names it by; none outside a page. */
type Placed = { child: LayoutChild; at?: string }

const placed = (children: LayoutChild[], at: string | undefined, ...steps: string[]): Placed[] =>
  children.map((child, index) => ({ child, ...(at !== undefined && { at: pointerOf(at, ...steps, index) }) }))

/** A text child with its `{{path}}`s filled from the records around it and the page's parameters, as a prop's are. */
const FilledText = ({ text }: { text: string }) => {
  const scope = useValueScope(text)
  return <>{fillText(text, (path) => valueText(scopeValue(scope, path)))}</>
}

const textChild = (text: string, key: number) => (text.includes('{{') ? <FilledText key={key} text={text} /> : <Fragment key={key}>{text}</Fragment>)

/** Text and links as they run in one line. */
const renderInline = (run: Placed[]) => run.map(({ child, at }, position) => (typeof child === 'string' ? textChild(child, position) : <DrawNode key={position} node={child} at={at} />))

/** Text, links and field components run together as one paragraph, like a sentence with a link in it; other elements stand alone. */
const renderChildren = (children: Placed[]) => {
  const runs: Placed[][] = []
  for (const entry of children) {
    const last = runs.at(-1)
    if (isInlineChild(entry.child) && last && isInlineChild(last[0]!.child)) last.push(entry)
    else runs.push([entry])
  }
  return runs.map((run, index) => {
    const [first] = run
    if (!isInlineChild(first!.child)) return <DrawNode key={index} node={first!.child as LayoutNode} at={first!.at} />
    return (
      <p key={index} className="leading-6">
        {renderInline(run)}
      </p>
    )
  })
}

const isElements = (value: LayoutValue): value is LayoutNode | LayoutNode[] => isLayoutNode(value) || (Array.isArray(value) && value.length > 0 && value.every(isLayoutNode))

/** Element props (`actions={...}`) rendered like children; the block decides where they go and in which record. */
const renderSlots = (node: LayoutNode, at: string | undefined) =>
  Object.fromEntries(Object.entries(node.props).flatMap(([name, value]) => (isElements(value) ? [[name, <>{renderChildren(slotted(value, at, name))}</>]] : [])))

// One element in a prop is at the prop itself, a list of them each at its index
const slotted = (value: LayoutNode | LayoutNode[], at: string | undefined, name: string): Placed[] =>
  Array.isArray(value) ? placed(value, at, 'props', name) : [{ child: value, ...(at !== undefined && { at: pointerOf(at, 'props', name) }) }]

const isObject = (value: unknown): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value)

// A <Trans> child as the text it runs as: its message in the user's language, each tag the element `components` gives
// it with the text inside the tag as its children
const transChildren = (node: LayoutNode, texts: ReaderTexts | undefined): LayoutChild[] => {
  const components = isObject(node.props.components) ? node.props.components : {}
  const tags = Object.fromEntries(Object.entries(components).flatMap(([tag, element]) => (isLayoutNode(element) ? [[tag, (chunks: unknown[]) => ({ ...element, children: [...element.children, ...(chunks as LayoutChild[])] })]] : [])))
  const formatted = formatMessage<LayoutNode>(texts, String(node.props.i18nKey), isObject(node.props.values) ? node.props.values : {}, tags)
  return Array.isArray(formatted) ? formatted.map((part) => (typeof part === 'string' || isLayoutNode(part) ? part : String(part))) : [formatted]
}

/** An element's children drawn where it stands, without the element itself, as a card draws its tree's root `Column`. */
export const RenderChildren = ({ node, at }: { node: LayoutNode; at?: string }) => <>{renderChildren(placed(node.children, at, 'children'))}</>

// One element as RenderNode draws it, inside the tree renderer RenderNode gives
const DrawNode = ({ node: written, at }: { node: LayoutNode; at?: string }) => {
  const { components } = useProjectUi()
  const frames = useFrameSlots()
  const texts = useAppTexts()
  // In a dialog, `@form` and `@data` read its inputs and function reads; the state its own props name, such as
  // `@form.valid`, draws it again when that changes
  const scope = useValueScope(written.props)
  // Its shown texts that are lines follow the scope's state, their state paths among those its props name
  const node = useMemo(() => withPropTexts(withShownLines(fillProps(written, scope), scope), texts), [written, scope, texts])
  if (node.type === 'Trans' && !node.custom) return <>{renderInline(transChildren(node, texts).map((child) => ({ child })))}</>
  if (isFrameNode(node)) {
    const fallback = node.fallback && <>{renderChildren(placed(node.fallback, at, 'fallback'))}</>
    const Frame = frames?.element
    return Frame ? <Frame node={node} {...(at !== undefined && { at })} fallback={fallback} /> : fallback
  }
  if (node.custom) {
    const Custom = components?.[node.type]
    // Field references reach the component as the names they reference; its children draw in the record its
    // `select` chose, and its declared reads reach it through useComponentReads
    const children = node.children.length > 0 ? <CustomChosen node={node}>{renderChildren(placed(node.children, at, 'children'))}</CustomChosen> : undefined
    return (
      <CustomOrFallback name={node.type} registered={Boolean(Custom)} fallback={node.fallback && <>{renderChildren(placed(node.fallback, at, 'fallback'))}</>}>
        {Custom && (
          <ComponentElement node={node} {...(at !== undefined && { at })}>
            <Custom {...unmarkFieldRefs(node.props)}>{children}</Custom>
          </ComponentElement>
        )}
      </CustomOrFallback>
    )
  }
  const Block = blocks[node.type]
  if (!Block) return <Problem>{text.rich('unknownBlock', { type: node.type })}</Problem>
  const className = typeof node.props.className === 'string' ? node.props.className : undefined
  const children = placed(node.children, at, 'children')
  // A Text and a Summary are one line, and a Link a piece of one: what they hold runs inline, in no paragraph of its own
  const block = (
    <Block node={node} at={at} slots={renderSlots(node, at)} className={className}>
      {node.type === 'Text' || node.type === 'Link' || node.type === 'Summary' ? renderInline(children) : renderChildren(node.type === 'Switch' ? children.filter(({ child }) => typeof child !== 'string') : children)}
    </Block>
  )
  const classed = className === undefined || ownClasses.has(node.type) ? block : <div className={className}>{block}</div>
  // A block with a fallback, such as a Graph's, draws it where the block cannot draw, as a custom component's does
  if (!node.fallback) return classed
  return (
    <CustomBoundary name={node.type} resetKey={node} fallback={<>{renderChildren(placed(node.fallback, at, 'fallback'))}</>}>
      {classed}
    </CustomBoundary>
  )
}

const treeRenderer: TreeRenderer = { node: DrawNode, children: RenderChildren }

/** Gives what it holds the tree renderer, so the trees it draws, such as cards', draw. */
export const TreeRendering = ({ children }: { children: ReactNode }) => (
  <TreeRendererScope value={treeRenderer}>
    {/* The state the tree's conditions and slots read: its actions' runs, its reads, its dialogs and the theme */}
    <PageStateStores>{children}</PageStateStores>
  </TreeRendererScope>
)

/**
 * One element of a composed page: a built-in block, a frame element, or the project's component registered under its name. A block's
 * `{{path}}`s are filled from the records around it and the page's parameters before it draws. `at` is its place in
 * the page's tree, by which a block finds its planned read.
 */
export const RenderNode = (props: { node: LayoutNode; at?: string }) => {
  const drawn = <DrawNode {...props} />
  return useHasTreeRenderer() ? drawn : <TreeRendering>{drawn}</TreeRendering>
}
