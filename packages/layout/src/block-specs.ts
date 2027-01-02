import type { BlockReads, ComponentReads, LayoutValue } from './node'
import { isLayoutNode } from './node'
import { cardGapRange, cardGridErrors, cardMinWidthRange, wholePlaceholder } from '@protobase/schema/internal'
import { isDiffNotes } from './diff-notes'
import { focusNoticeLevels, focusZones } from './focus'
import { isActionDisableList } from './action-disable'
import { isTextLines } from './text-lines'
import { parseCondition } from './condition'
import { stepUpWordKeys } from './step-up'
import { isCountedText } from './counted-text'

// What each built-in block accepts at runtime, for trees written without TypeScript or built by hand. The types in
// blocks.ts say the same for the compiler.

type Kind = 'shown' | 'choiceValue' | 'transValues' | 'transComponents' | 'choices' | 'sort' | 'filter' | 'pagination' | 'referenceLink' | 'text' | 'content' | 'texts' | 'integer' | 'elements' | 'values' | 'span' | 'columns' | 'format' | 'variant' | 'mode' | 'label' | 'amount' | 'scalar' | 'address' | 'chartType' | 'bucket' | 'range' | 'cardsLayout' | 'cardRowLayout' | 'cardWidth' | 'cardMinWidth' | 'cardGap' | 'pageWidth' | 'rowButton' | 'textAs' | 'boolean' | 'toolCalls' | 'tableColumns' | 'locales' | 'intlOptions' | 'dateFormat' | 'textFormat' | 'graphLayout' | 'graphDirection' | 'diffNotes' | 'formChoices' | 'inputType' | 'query' | 'formColumns' | 'focusZone' | 'noticeLevel' | 'panelSide' | 'names' | 'bannerTone' | 'functionChoices' | 'selectChoices' | 'fileSend' | 'actionFailure' | 'formFailure' | 'actionAsk' | 'idList' | 'go' | 'actionDisable' | 'intro' | 'inputWording' | 'fieldControl' | 'passwordFill' | 'stepUpLook' | 'stepUpResend' | 'falseOnly' | 'stepUpWording' | 'copyWords' | 'dialogFocus' | 'pageFormFailure' | 'density' | 'stepUpPlace' | 'leaveOut' | 'noButton' | 'checkboxLook' | 'focusWhen' | 'shownOrNone' | 'lines' | 'actionSize' | 'pageOrganization' | 'groupHold' | 'groupLine' | 'inputTransform' | 'logoTint' | 'again' | 'initialFocus' | 'rules' | 'inputLabel' | 'items' | 'recordDefault' | 'countedShown' | 'requiredWhen' | 'condition' | 'shownLines' | 'textLines' | 'submitLines' | 'linkVia' | 'selectCards' | 'progressShow' | 'stepUpWords' | 'numberFormat' | 'logFailure' | 'titleLevel' | 'inputPatterns' | 'checkAs' | 'stepUpByEmail' | 'share' | 'wideShare' | 'narrowPicture'

type PropSpec = { kind: Kind; required?: true }

export type { BlockReads }

/** A block's props and children, and what it reads: one read, or several, each a part of the plan named by its resource prop. */
export type BlockSpec = { props: Record<string, PropSpec>; children: boolean; reads?: ComponentReads }

const optional = (kind: Kind): PropSpec => ({ kind })
const required = (kind: Kind): PropSpec => ({ kind, required: true })

const heading = { title: optional('shown'), description: optional('shown'), actions: optional('elements') }
const data = { resource: required('text'), filter: optional('text'), sort: optional('text') }
const reads: BlockReads = { resource: 'resource', filter: 'filter', sort: 'sort' }
const listShape = { sort: optional('sort'), filter: optional('filter'), perPage: optional('integer') }
const inlineField = { source: required('text'), emptyText: optional('text') }
const intl = { locales: optional('locales'), options: optional('intlOptions') }
const formInput = { name: required('text'), label: required('inputLabel'), labelHidden: optional('boolean'), help: optional('shownLines'), required: optional('boolean'), defaultValue: optional('scalar') }

const specs: Record<string, BlockSpec> = {
  Page: { children: true, props: { title: required('shown'), description: optional('shown'), actions: optional('elements'), width: optional('pageWidth'), params: optional('texts'), organization: optional('pageOrganization') } },
  Grid: { children: true, props: { columns: optional('columns'), span: optional('span') } },
  Card: { children: true, props: { ...heading, span: optional('span') } },
  Stat: {
    children: false,
    props: { label: required('shown'), value: optional('scalar'), resource: optional('text'), filter: optional('text'), field: optional('text'), format: optional('format'), description: optional('shown'), span: optional('span') },
    reads: { resource: 'resource', filter: 'filter' },
  },
  RecordCard: { children: true, props: { ...data, ...heading, recordKey: optional('text'), empty: optional('shown'), span: optional('span') }, reads },
  Field: { children: false, props: { source: required('text'), label: optional('label'), format: optional('format'), emptyText: optional('shown') } },
  Diff: { children: false, props: { ...inlineField, notes: optional('diffNotes') } },
  CodeBlock: { children: false, props: inlineField },
  CopyButton: { children: false, props: { source: optional('text'), value: optional('text'), label: optional('shown'), name: optional('text'), variant: optional('variant'), copied: optional('text'), refused: optional('text') } },
  ProgressSteps: { children: false, props: { source: required('text'), label: optional('text'), state: optional('text') } },
  ActionGroup: { children: true, props: { hold: optional('groupHold'), line: optional('groupLine'), lineClassName: optional('text') } },
  Menu: { children: true, props: { label: required('shown'), variant: optional('variant'), chevron: optional('boolean'), sheet: optional('boolean') } },
  MenuDivider: { children: false, props: {} },
  Banner: { children: true, props: { tone: optional('bannerTone'), title: optional('shown'), param: optional('text'), value: optional('text'), corner: optional('boolean'), closesAfter: optional('integer') } },
  // Without `resource`, it draws the list around it and reads nothing; its children draw the row `select` chose
  Table: { children: true, reads, props: { ...data, resource: optional('text'), ...heading, columns: optional('tableColumns'), button: optional('rowButton'), bulk: optional('boolean'), limit: optional('integer'), display: optional('text'), empty: optional('shown'), span: optional('span'), select: optional('text'), parent: optional('text'), parentKey: optional('text') } },
  SelectInput: { children: false, props: { source: required('text'), choices: optional('choices'), label: optional('shown'), defaultValue: optional('scalar'), local: optional('boolean') } },
  CardRow: { children: true, props: { ...data, ...heading, layout: optional('cardRowLayout'), rules: optional('rules'), limit: optional('integer'), empty: optional('shown'), span: optional('span') }, reads },
  RecordRow: { children: false, props: { ...data, ...heading, limit: optional('integer'), display: optional('text'), minWidth: optional('cardMinWidth'), gap: optional('cardGap'), empty: optional('shown'), span: optional('span') }, reads },
  RecordCards: {
    children: false,
    reads: { ...reads, fields: 'fields' },
    props: {
      ...data,
      ...heading,
      layout: optional('cardsLayout'),
      cardWidth: optional('cardWidth'),
      minWidth: optional('cardMinWidth'),
      gap: optional('cardGap'),
      fields: optional('texts'),
      cardActions: optional('texts'),
      limit: optional('integer'),
      display: optional('text'),
      empty: optional('shown'),
      span: optional('span'),
    },
  },
  Chart: {
    children: false,
    reads: { resource: 'resource', filter: 'filter' },
    props: {
      ...heading,
      resource: required('text'),
      filter: optional('text'),
      groupBy: required('text'),
      splitBy: optional('text'),
      type: optional('chartType'),
      sum: optional('text'),
      average: optional('text'),
      granularity: optional('bucket'),
      range: optional('range'),
      limit: optional('integer'),
      empty: optional('shown'),
      span: optional('span'),
    },
  },
  // Its children draw the bar `select` chose
  Timeline: {
    children: true,
    reads: { resource: 'resource', filter: 'filter' },
    props: {
      ...heading,
      resource: required('text'),
      filter: optional('text'),
      lane: required('text'),
      bar: required('text'),
      start: required('text'),
      end: required('text'),
      color: required('text'),
      limit: optional('integer'),
      empty: optional('shown'),
      span: optional('span'),
      select: optional('text'),
    },
  },
  // Two reads, its nodes and its edges; its children draw the node `select` chose, and `node` each node
  Graph: {
    children: true,
    reads: [
      { resource: 'nodes', filter: 'filter', fields: ['label', 'group', 'status', 'x', 'y'], select: 'select' },
      { resource: 'edges', filter: 'edgeFilter', fields: ['source', 'target', 'edgeLabel', 'edgeStatus'] },
    ],
    props: {
      nodes: required('text'),
      edges: required('text'),
      source: required('text'),
      target: required('text'),
      label: required('text'),
      group: optional('text'),
      status: optional('text'),
      node: optional('elements'),
      filter: optional('text'),
      edgeFilter: optional('text'),
      edgeLabel: optional('text'),
      edgeStatus: optional('text'),
      animated: optional('text'),
      dashed: optional('text'),
      dotted: optional('text'),
      layout: optional('graphLayout'),
      direction: optional('graphDirection'),
      x: optional('text'),
      y: optional('text'),
      select: optional('text'),
      empty: optional('shown'),
    },
  },
  Progress: { children: false, props: { value: required('amount'), max: optional('amount'), label: optional('shown'), barLabel: optional('shown'), failed: optional('condition'), show: optional('progressShow'), span: optional('span') } },
  ModalForm: {
    children: false,
    props: { mode: required('mode'), label: required('shown'), fields: required('texts'), resource: optional('text'), recordKey: optional('text'), title: optional('shown'), values: optional('values'), variant: optional('variant') },
  },
  Thread: {
    children: false,
    reads: { resource: 'resource', filter: 'filter' },
    props: { ...heading, resource: required('text'), filter: optional('text'), sender: optional('text'), time: required('text'), text: required('text'), status: optional('text'), working: optional('text'), calls: optional('toolCalls'), limit: optional('integer'), empty: optional('shown'), span: optional('span') },
  },
  Composer: { children: false, props: { resource: required('text'), field: required('text'), values: optional('values'), placeholder: optional('text'), span: optional('span') } },
  Call: { children: false, props: { function: required('text'), query: optional('query'), names: optional('names'), others: optional('text') } },
  LogStream: { children: false, props: { function: required('text'), query: optional('query'), every: optional('integer'), title: optional('shown'), titleLevel: optional('titleLevel'), boxLabel: optional('text'), emptyText: optional('shown'), runningText: optional('shown'), box: optional('boolean'), failure: optional('logFailure') } },
  Open: { children: false, props: { name: required('text'), label: required('text'), expanded: optional('boolean') } },
  Close: { children: false, props: { name: required('text'), label: required('text') } },
  Reveal: { children: true, props: { field: optional('text'), reveal: optional('text'), label: optional('shown'), masked: optional('text'), busy: optional('text'), stepUp: optional('stepUpWording'), copy: optional('copyWords'), hide: optional('text'), failure: optional('formFailure') } },
  Image: { children: false, props: { function: optional('text'), src: optional('text'), alt: optional('text'), width: optional('integer'), height: optional('integer'), refresh: optional('integer') } },
  Action: { children: false, props: { name: required('text'), resource: optional('text'), logo: optional('text'), logoTint: optional('logoTint'), label: optional('shown'), variant: optional('variant'), count: optional('boolean'), title: optional('shown'), disable: optional('actionDisable'), all: optional('boolean'), intro: optional('intro'), inputs: optional('inputWording'), submitDisabled: optional('condition'), failure: optional('actionFailure'), report: optional('boolean'), ran: optional('lines'), ask: optional('actionAsk'), keep: optional('text'), submit: optional('lines'), initialFocus: optional('initialFocus'), size: optional('actionSize'), spinner: optional('boolean'), pressable: optional('boolean') } },
  // A record's focus page and the parts that fill it (`focus.ts`); a picker and a create form for its panels
  FocusPage: { children: true, props: { label: optional('text') } },
  FocusSlot: { children: true, props: { zone: required('focusZone'), fallback: optional('boolean') } },
  FocusActions: { children: false, props: { names: required('texts') } },
  FocusNotice: { children: true, props: { level: required('noticeLevel'), actions: optional('elements') } },
  FocusPanel: { children: true, props: { name: required('text'), title: required('text'), side: optional('panelSide'), opener: optional('focusZone') } },
  ShownFile: { children: true, props: { source: required('text'), label: optional('text'), detail: optional('text'), next: optional('text'), siblings: optional('texts') } },
  SearchPicker: { children: false, reads, props: { ...data, limit: optional('integer'), label: required('text'), detail: optional('text'), search: optional('text'), to: optional('address') } },
  InPlaceForm: { children: false, props: { submit: required('shown'), fields: required('texts'), resource: optional('text'), values: optional('values') } },
  RelatedList: {
    children: true,
    reads: { resource: 'reference', filter: 'filter', sort: 'sort' },
    props: { reference: required('text'), target: required('text'), source: optional('text'), ...listShape, empty: optional('shown'), pagination: optional('pagination') },
  },
  LinkedRecords: { children: true, reads: { resource: 'reference', filter: 'filter', sort: 'sort' }, props: { source: required('text'), reference: required('text'), ...listShape, empty: optional('shown') } },
  FieldItems: { children: true, props: { source: required('text') } },
  RecordRepeater: { children: true, props: {} },
  DataTable: { children: true, props: {} },
  DataColumn: { children: true, props: { label: required('shown') } },
  LinkedRecord: { children: true, reads: { resource: 'reference' }, props: { source: required('text'), reference: required('text'), link: optional('referenceLink'), empty: optional('shown') } },
  Show: { children: true, props: { when: required('text'), fallback: optional('content') } },
  Refresh: { children: true, props: { every: required('integer'), when: optional('text'), until: optional('text'), times: optional('integer'), ranOut: optional('elements') } },
  StepUp: { children: true, props: { minutes: optional('integer'), title: optional('text'), why: optional('text'), confirmed: optional('text'), place: optional('stepUpPlace'), words: optional('stepUpWords'), look: optional('stepUpLook'), resend: optional('stepUpResend'), byEmail: optional('stepUpByEmail'), rereads: optional('integer') } },
  Switch: { children: true, props: { fallback: optional('content') } },
  Match: { children: true, props: { when: required('text') } },
  Link: { children: true, props: { via: optional('linkVia'), href: optional('text'), to: optional('address'), variant: optional('variant'), title: optional('text'), logo: optional('text'), logoTint: optional('logoTint'), logoAlone: optional('boolean'), reload: optional('boolean'), sameTab: optional('boolean'), newTab: optional('boolean') } },
  Tabs: { children: true, props: { param: optional('text') } },
  Tab: { children: true, props: { name: required('text'), label: required('shown') } },
  Settings: { children: false, props: { resource: required('text'), fields: optional('texts'), title: optional('shown'), description: optional('shown'), span: optional('span') } },
  Users: { children: false, props: {} },
  Profile: { children: false, props: {} },
  Password: { children: false, props: {} },
  Passkeys: { children: false, props: {} },
  TwoFactor: { children: false, props: {} },
  ConnectedAccounts: { children: false, props: {} },
  PersonalMail: { children: false, props: {} },
  Connections: { children: false, props: {} },
  Devices: { children: false, props: {} },
  ConnectedApps: { children: false, props: {} },
  PersonalAccessTokens: { children: false, props: {} },
  DeleteAccount: { children: false, props: {} },
  AnalyticsConsent: { children: false, props: {} },
  Box: { children: true, props: { current: optional('condition'), label: optional('text'), note: optional('boolean'), title: optional('text') } },
  CardTitle: { children: false, props: { source: required('text'), badge: optional('text') } },
  CardSubtitle: { children: false, props: { source: required('text') } },
  CardCode: { children: false, props: { source: required('text') } },
  CardAmount: { children: false, props: { sources: required('texts') } },
  CardMeta: { children: false, props: { sources: required('texts') } },
  CardFlags: { children: false, props: { sources: required('texts') } },
  CardFooter: { children: false, props: { sources: required('texts') } },
  CardPicture: { children: false, props: {} },
  CardFavorite: { children: false, props: {} },
  CardDots: { children: false, props: {} },
  // A list page's own: its root, which holds the list's state, and the parts of the page that draw from it
  ListPage: { children: true, props: {} },
  ListHeader: { children: false, props: {} },
  ListSearch: { children: false, props: {} },
  ListFilters: { children: false, props: {} },
  FilterChips: { children: false, props: {} },
  SortMenu: { children: false, props: {} },
  DisplaySwitch: { children: false, props: {} },
  ListChart: { children: false, props: {} },
  ListDisplay: { children: false, props: {} },
  ListTable: { children: false, props: {} },
  ListCards: { children: false, props: {} },
  // A record page's own: its root, which holds the record and its form, and the parts of the page that draw from it
  RecordPage: { children: true, props: {} },
  RecordTitle: { children: false, props: {} },
  RecordNotices: { children: false, props: {} },
  RecordColumns: { children: true, props: {} },
  RecordMain: { children: true, props: {} },
  RecordSidebar: { children: true, props: {} },
  SaveControls: { children: false, props: {} },
  RecordActions: { children: false, props: {} },
  RecordSummary: { children: false, props: {} },
  Timestamps: { children: false, props: {} },
  IncomingRecords: { children: false, props: {} },
  // An email's own: its root, which the template gives, a button that opens a full address, and a rule
  Email: { children: true, props: {} },
  Button: { children: true, props: { href: required('text') } },
  Divider: { children: false, props: {} },
  Row: { children: true, props: {} },
  Column: { children: true, props: {} },
  Text: { children: true, props: { as: optional('textAs'), title: optional('text') } },
  // A text in the reader's language: its message by key, the values it formats and the elements its tags become
  Trans: { children: false, props: { i18nKey: required('text'), values: optional('transValues'), components: optional('transComponents') } },
  Details: { children: true, props: { open: optional('boolean'), name: optional('text') } },
  Summary: { children: true, props: { openText: optional('text') } },
  TextField: { children: false, props: { ...inlineField, format: optional('textFormat'), locales: optional('locales') } },
  NumberField: { children: false, props: { ...inlineField, ...intl, format: optional('numberFormat') } },
  DateField: { children: false, props: { ...inlineField, ...intl, showDate: optional('boolean'), showTime: optional('boolean'), format: optional('dateFormat') } },
  DateRangeField: { children: false, props: { ...inlineField, ...intl, to: required('text'), sameYear: optional('intlOptions'), separator: optional('text') } },
  BooleanField: { children: false, props: { ...inlineField, valueLabelTrue: optional('text'), valueLabelFalse: optional('text') } },
  UrlField: { children: false, props: { ...inlineField, content: optional('text'), sameTab: optional('boolean') } },
  ChipField: { children: false, props: inlineField },
  // A dialog's own: its root, an API function's answer its children read, its inputs and where errors no input claims show
  Dialog: { children: true, props: { back: optional('text'), backTo: optional('text'), title: required('shown'), description: optional('shown'), submit: optional('textLines'), submitDisabled: optional('condition'), close: optional('text'), button: optional('noButton'), stays: optional('focusWhen'), holdCancel: optional('boolean'), closeButton: optional('boolean'), holdClose: optional('boolean'), opensAfterRead: optional('boolean'), initialFocus: optional('dialogFocus') } },
  CreatePage: { children: true, props: { title: optional('shown'), submit: optional('countedShown'), errorTitle: optional('shown'), cancel: optional('boolean'), defaults: optional('text'), defaultsQuery: optional('query'), defaultsSeed: optional('text'), call: optional('text'), answer: optional('text'), go: optional('go'), newTab: optional('boolean'), keepAnswers: optional('boolean'), clearHidden: optional('boolean'), validate: optional('text') } },
  EditField: { children: false, props: { source: required('text'), label: optional('shown'), control: optional('fieldControl') } },
  FieldInput: { children: false, props: { source: required('text'), label: optional('shown'), help: optional('shown'), control: optional('fieldControl'), required: optional('requiredWhen'), clears: optional('texts'), disabled: optional('text'), regenerate: optional('shown'), plain: optional('boolean') } },
  CreateCount: { children: false, props: { name: required('text'), label: required('shown'), max: required('integer'), numbered: optional('texts'), help: optional('shown') } },
  Created: { children: true, props: { title: optional('countedShown'), when: optional('text'), open: optional('countedShown') } },
  Section: { children: true, props: { title: required('shown'), help: optional('shown'), columns: optional('formColumns') } },
  ImageOverlay: { children: true, props: { src: required('text'), alt: required('text'), narrow: optional('narrowPicture') } },
  Pin: { children: true, props: { x: required('share'), y: required('share'), width: required('wideShare'), label: required('shown') } },
  Steps: { children: true, props: {} },
  Step: { children: true, props: { name: required('text'), label: required('shown') } },
  FileInput: { children: true, props: { name: required('text'), function: required('text'), label: required('shown'), help: optional('shown'), accept: optional('text'), query: optional('query'), required: optional('boolean'), send: optional('fileSend'), failure: optional('formFailure'), keepsPreview: optional('falseOnly'), readingText: optional('text') } },
  Connect: { children: true, props: { name: required('text'), function: required('text'), label: required('shown'), help: optional('shown'), query: optional('query'), connected: optional('condition'), connectedLabel: optional('shown'), connectedHelp: optional('shown'), rereads: optional('boolean'), failure: optional('formFailure') } },
  FunctionData: { children: true, props: { name: required('text'), function: required('text'), query: optional('query'), failed: optional('shown'), failure: optional('formFailure'), loading: optional('shownOrNone'), loadingClassName: optional('text'), failureClassName: optional('text') } },
  Input: { children: false, props: { ...formInput, type: optional('inputType'), placeholder: optional('text'), suffix: optional('text'), minLength: optional('integer'), spin: optional('boolean'), scan: optional('boolean'), browserChecks: optional('boolean'), patterns: optional('inputPatterns'), checkAs: optional('checkAs'), live: optional('boolean'), takesRefusal: optional('boolean'), requiredText: optional('text'), autoComplete: optional('passwordFill'), trim: optional('boolean'), disabled: optional('condition'), value: optional('textLines'), look: optional('checkboxLook'), transform: optional('inputTransform'), pattern: optional('text'), patternText: optional('text'), changed: optional('boolean') } },
  Select: { children: false, props: { ...formInput, choices: required('selectChoices'), value: optional('scalar'), emptyText: optional('shown'), cards: optional('selectCards'), none: optional('shown'), requiredText: optional('text'), legend: optional('boolean'), combobox: optional('boolean') } },
  Segmented: { children: false, props: { ...formInput, choices: required('formChoices') } },
  TypedConfirm: { children: false, props: { name: required('text'), label: required('inputLabel'), help: optional('shown'), required: optional('boolean'), value: required('text') } },
  Checklist: { children: false, props: { name: required('text'), label: required('inputLabel'), help: optional('shown'), required: optional('boolean'), choices: required('functionChoices'), all: optional('boolean'), defaultValue: optional('idList') } },
  ChoiceButton: { children: false, props: { name: required('text'), value: required('choiceValue'), label: required('shown'), variant: optional('variant'), disabled: optional('condition') } },
  FunctionCall: { children: true, props: { name: required('text'), function: required('text'), label: required('shown'), help: optional('shown'), body: optional('values'), needs: optional('texts'), clears: optional('texts'), resetOn: optional('texts'), again: optional('again') } },
  Confirm: { children: false, props: { name: required('text'), label: required('shown'), help: optional('shown'), required: optional('boolean') } },
  Errors: { children: false, props: {} },
  ItemsInput: {
    children: true,
    props: { name: required('text'), label: required('inputLabel'), help: optional('shown'), required: optional('boolean'), items: required('items'), itemKey: optional('text'), listKey: optional('text'), heading: optional('text'), detail: optional('text'), tick: optional('shown'), blocked: optional('text'), blockedText: optional('text'), ticked: optional('boolean'), pick: optional('boolean'), more: optional('shown'), countText: optional('text') },
  },
  RecordInput: { children: false, props: { name: required('text'), label: required('inputLabel'), help: optional('shown'), required: optional('boolean'), resource: required('text'), can: optional('text'), multiple: optional('boolean'), defaultValue: optional('recordDefault') } },
  // A page's form, which takes a dialog's inputs, and what it shows once it is sent
  Form: {
    children: true,
    props: { submit: required('submitLines'), call: optional('text'), body: optional('values'), create: optional('text'), each: optional('text'), answer: optional('text'), go: optional('go'), newTab: optional('boolean'), keepAnswers: optional('boolean'), oneByOne: optional('boolean'), errorTitle: optional('shown'), openMade: optional('boolean'), submitDisabled: optional('condition'), validate: optional('text'), madeWith: optional('text'), clearHidden: optional('boolean'), bodiesFrom: optional('text'), again: optional('boolean'), row: optional('boolean'), keepRefusal: optional('boolean'), announce: optional('boolean'), goWhen: optional('condition'), validateEmpty: optional('boolean'), closes: optional('text'), failure: optional('pageFormFailure'), beside: optional('elements'), leaveOut: optional('leaveOut'), density: optional('density') },
  },
  Answered: { children: true, props: { title: optional('shown'), again: optional('shown'), focus: optional('focusWhen'), alert: optional('boolean') } },
  AnswerAgain: { children: false, props: { label: required('shown') } },
}

// Every built-in element takes Tailwind classes for its outer element.
export const blockSpecs: Record<string, BlockSpec> = Object.fromEntries(Object.entries(specs).map(([name, spec]) => [name, { ...spec, props: { ...spec.props, className: optional('text') } }]))

const formats = ['relative', 'absolute', 'compact', 'percent', 'bytes', 'decimal-bytes', 'badge', 'code', 'text', 'duration', 'seconds']
const variants = ['primary', 'secondary', 'danger', 'ghost']
const chartTypes = ['bar', 'line', 'donut']
const buckets = ['hour', 'day', 'week', 'month', 'year']
const ranges = ['7d', '30d', '90d', '1y', 'all']
const cardsLayouts = ['stack', 'carousel']
const cardRowLayouts = ['row', 'list']
const cardWidths = ['1/4', '1/3', '1/2', '2/3']
const pageWidths = ['column', 'full']
const inputTypes = ['text', 'multiline', 'email', 'number', 'date', 'checkbox', 'secret', 'secret-multiline', 'password']
const textTags = ['p', 'span', 'strong', 'em', 'h1', 'h2', 'h3', 'h4', 'pre']

const oneOf = (values: readonly string[]): [test: (value: LayoutValue) => boolean, expected: string] => [(value) => typeof value === 'string' && values.includes(value), values.join(', ')]

const isObject = (value: LayoutValue): value is Record<string, LayoutValue> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isRowButtonChoice = (value: LayoutValue | undefined) =>
  value !== undefined && isObject(value) && !isLayoutNode(value) && typeof value.label === 'string' && ((value.to !== undefined && isObject(value.to) && typeof value.to.kind === 'string') || typeof value.href === 'string')

const isToolCalls = (value: LayoutValue) =>
  isObject(value) &&
  !isLayoutNode(value) &&
  ['resource', 'name', 'time', 'status'].every((name) => typeof value[name] === 'string') &&
  ['filter', 'input', 'result', 'error'].every((name) => value[name] === undefined || typeof value[name] === 'string') &&
  Object.keys(value).every((name) => ['resource', 'filter', 'name', 'time', 'status', 'input', 'result', 'error'].includes(name))

const isTableColumn = (value: LayoutValue) =>
  typeof value === 'string' ||
  (isObject(value) && !isLayoutNode(value) && typeof value.name === 'string' && typeof value.priority === 'number' && Number.isInteger(value.priority) && value.priority > 0 && Object.keys(value).every((name) => name === 'name' || name === 'priority'))

// react-admin's choice, `{ id, name }`
// Only Select cards take pictures and only a Checklist can have a choice covering the others.
const isChoice = (value: LayoutValue, input?: 'Select' | 'Checklist') =>
  isObject(value) &&
  !isLayoutNode(value) &&
  (typeof value.id === 'string' || typeof value.id === 'number') &&
  typeof value.name === 'string' &&
  (value.description === undefined || typeof value.description === 'string') &&
  (value.images === undefined || (input === 'Select' && Array.isArray(value.images) && value.images.every((image) => typeof image === 'string'))) &&
  (value.details === undefined || (Array.isArray(value.details) && value.details.every((line) => typeof line === 'string'))) &&
  Object.keys(value).every((key) => ['id', 'name', 'description', 'images', 'details'].includes(key) || (input === 'Checklist' && key === 'coversAll' && typeof value.coversAll === 'boolean'))

// react-admin's `{ field, order }`, or AIP-132 text
const isSort = (value: LayoutValue) =>
  typeof value === 'string' || (isObject(value) && typeof value.field === 'string' && (value.order === 'ASC' || value.order === 'DESC') && Object.keys(value).length === 2)

// react-admin's object of equalities, each a scalar value, or AIP-160 text
const isTrans = (value: LayoutValue) => isLayoutNode(value) && value.type === 'Trans'

const isFilter = (value: LayoutValue) => typeof value === 'string' || (isObject(value) && !isLayoutNode(value) && Object.values(value).every((item) => item === null || ['string', 'number', 'boolean'].includes(typeof item)))

const checks: Record<Kind, [test: (value: LayoutValue) => boolean, expected: string]> = {
  choices: [(value) => Array.isArray(value) && value.every((item) => isChoice(item)), "a list of choices, such as [{ id: '7d', name: 'Last 7 days' }]"],
  sort: [isSort, "an AIP-132 order such as 'created_at desc', or { field, order: 'ASC' | 'DESC' }"],
  filter: [isFilter, "an AIP-160 filter such as 'status = \"open\"', or an object of field values such as { status: 'open' }"],
  pagination: [(value) => value === 'more', "'more'"],
  referenceLink: [(value) => value === 'edit' || value === 'show' || value === false, "'edit', 'show' or false"],
  text: [(value) => typeof value === 'string', 'text'],
  shown: [(value) => typeof value === 'string' || isTrans(value) || (Array.isArray(value) && isTextLines(value)), 'text, a <Trans i18nKey="..." />, or lines of { when?, text }, such as [{ when: \'@action.restore.running\', text: \'Restoring\' }, { text: \'Restore\' }]'],
  transValues: [(value) => isObject(value) && !isLayoutNode(value) && Object.values(value).every((item) => item === null || ['string', 'number', 'boolean'].includes(typeof item)), "values by name, such as { name: '{{title}}', count: 3 }"],
  // A tag's element holds the message's text inside the tag and nothing of its own, so it reads no data
  transComponents: [
    (value) => isObject(value) && !isLayoutNode(value) && Object.values(value).every((item) => isLayoutNode(item) && !item.custom && ['Text', 'Link', 'Button'].includes(item.type) && item.children.length === 0),
    'empty elements by tag name, each a <Text>, <Link> or <Button>, such as { b: <Text as="strong" /> }',
  ],
  content: [(value) => typeof value === 'string' || isLayoutNode(value) || (Array.isArray(value) && value.every(isLayoutNode)), 'text, an element or a list of elements'],
  boolean: [(value) => typeof value === 'boolean', 'true or false'],
  texts: [(value) => Array.isArray(value) && value.every((item) => typeof item === 'string'), 'a list of names'],
  integer: [(value) => typeof value === 'number' && Number.isInteger(value) && value > 0, 'a positive whole number'],
  elements: [(value) => isLayoutNode(value) || (Array.isArray(value) && value.every(isLayoutNode)), 'an element or a list of elements'],
  values: [(value) => isObject(value) && !isLayoutNode(value), 'an object of field values'],
  span: [(value) => value === 1 || value === 2 || value === 3 || value === 4, '1, 2, 3 or 4'],
  columns: [(value) => value === 1 || value === 2 || value === 3 || value === 4, '1, 2, 3 or 4'],
  format: [(value) => typeof value === 'string' && formats.includes(value), formats.join(', ')],
  variant: [(value) => typeof value === 'string' && variants.includes(value), variants.join(', ')],
  mode: [(value) => value === 'create' || value === 'edit', 'create or edit'],
  label: [(value) => typeof value === 'string' || isTrans(value) || value === false, 'text, a <Trans />, or false for none'],
  amount: [(value) => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)), 'a number or a field name'],
  scalar: [(value) => typeof value === 'string' || typeof value === 'number', 'text or a number'],
  choiceValue: [(value) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean', 'text, a number, true or false'],
  chartType: oneOf(chartTypes),
  bucket: oneOf(buckets),
  range: oneOf(ranges),
  cardsLayout: oneOf(cardsLayouts),
  cardRowLayout: oneOf(cardRowLayouts),
  cardWidth: oneOf(cardWidths),
  cardMinWidth: [(value) => typeof value === 'number' && cardGridErrors({ minWidth: value }).length === 0, `a whole number of pixels from ${cardMinWidthRange.min} to ${cardMinWidthRange.max}`],
  cardGap: [(value) => typeof value === 'number' && cardGridErrors({ gap: value }).length === 0, `a whole number of pixels from ${cardGapRange.min} to ${cardGapRange.max}`],
  pageWidth: oneOf(pageWidths),
  textAs: oneOf(textTags),
  address: [(value) => isObject(value) && !isLayoutNode(value) && typeof value.kind === 'string', "an address, such as { kind: 'list', resource: 'orders' }"],
  go: [(value) => typeof value === 'string' || (isObject(value) && !isLayoutNode(value) && typeof value.kind === 'string'), "an https: or mailto: URL, or an address, such as { kind: 'record', resource: 'apps', key: '{{@data.answer.id}}' }"],
  toolCalls: [isToolCalls, "tool calls, such as { resource: 'tool_calls', name: 'tool', time: 'called_at', status: 'status' }, also taking filter, input, result and error"],
  locales: [(value) => typeof value === 'string' || (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string')), "a locale or a list of them, such as 'nl-NL'"],
  intlOptions: [
    (value) => isObject(value) && !isLayoutNode(value) && Object.values(value).every((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'),
    "Intl options, such as { style: 'currency', currency: 'EUR' }",
  ],
  dateFormat: oneOf(['relative', 'relative-short']),
  textFormat: oneOf(['country', 'currencySign']),
  logFailure: oneOf(['line', 'replace']),
  titleLevel: [(value) => value === 2 || value === 3, '2 or 3'],
  numberFormat: oneOf(['duration', 'seconds', 'bytes', 'decimal-bytes']),
  graphLayout: oneOf(['layered', 'force']),
  graphDirection: oneOf(['down', 'right']),
  diffNotes: [isDiffNotes, "the fields of a note, such as { path: 'path', line: 'line', text: 'body' }, also taking side and author"],
  fieldControl: oneOf(['segmented']),
  passwordFill: oneOf(['new-password', 'current-password', 'off']),
  dialogFocus: oneOf(['close', 'none']),
  stepUpLook: oneOf(['line']),
  stepUpResend: oneOf(['first']),
  falseOnly: [(value) => value === false, 'false'],
  stepUpByEmail: [(value) => value === false || value === 'always', "false or 'always'"],
  inputPatterns: [(value) => Array.isArray(value) && value.length > 0 && value.every((rule) => isObject(rule) && !isLayoutNode(rule) && typeof rule.match === 'string' && typeof rule.text === 'string' && Object.keys(rule).every((key) => key === 'match' || key === 'text')), "a list of { match, text }, each a regular expression the answer must match and the words for when it does not"],
  checkAs: oneOf(['trimmed-lowercase']),
  stepUpWording: [(value) => isObject(value) && !isLayoutNode(value) && Object.keys(value).every((key) => ['title', 'why', 'words', 'look', 'resend', 'byEmail'].includes(key)) && (value.look === undefined || value.look === 'line') && (value.resend === undefined || value.resend === 'first') && (value.byEmail === undefined || value.byEmail === false || value.byEmail === 'always') && (value.title === undefined || typeof value.title === 'string') && (value.why === undefined || typeof value.why === 'string') && (value.words === undefined || checks.stepUpWords[0](value.words)), "the app's words for its confirmation, such as { title: 'Confirm it\'s you', words: { codeSent: 'We emailed you a code.' } }"],
  copyWords: [(value) => isObject(value) && !isLayoutNode(value) && Object.entries(value).every(([key, word]) => ['label', 'copied', 'refused'].includes(key) && typeof word === 'string'), "a Copy button's words, such as { label: 'Copy', copied: 'Copied', refused: 'Select it to copy' }"],
  density: oneOf(['compact']),
  stepUpPlace: oneOf(['after']),
  leaveOut: [(value) => isObject(value) && !isLayoutNode(value) && Object.values(value).every((when) => typeof when === 'string' && parseCondition(when).ok), "keys of body and the condition that leaves each out, such as { email: '@form.myself' }"],
  noButton: [(value) => value === false || (typeof value === 'string' && parseCondition(value).ok), 'false, for a dialog its ChoiceButtons answer, or a condition, such as "@read.servers.value.count > 0", while which it has its button'],
  checkboxLook: oneOf(['card']),
  lines: [isTextLines, 'text, or lines of { when?, text }, such as [{ when: "@data.merge.merged", text: "Merged" }, { text: "Not merged" }]'],
  actionSize: oneOf(['sm', 'md']),
  pageOrganization: [(value) => isObject(value) && !isLayoutNode(value) && typeof value.param === 'string' && typeof value.notMember === 'string' && Object.keys(value).every((key) => key === 'param' || key === 'notMember'), "{ param, notMember }, such as { param: 'workspace', notMember: 'This workspace is not one of yours.' }"],
  groupHold: oneOf(['running', 'answered', 'none']),
  groupLine: oneOf(['top', 'bottom', 'replace']),
  progressShow: oneOf(['percent']),
  stepUpWords: [(value) => typeof value === 'object' && value !== null && !Array.isArray(value) && Object.entries(value).every(([key, word]) => (stepUpWordKeys as readonly string[]).includes(key) && typeof word === 'string' && word.trim() !== ''), `an object of words by ${stepUpWordKeys.join(', ')}`],
  selectCards: [(value) => value === true || value === false || value === 'radio' || value === 'ring', "true, false, 'radio' or 'ring'"],
  inputTransform: oneOf(['lowercase', 'uppercase']),
  logoTint: oneOf(['text']),
  again: [(value) => isObject(value) && !isLayoutNode(value) && typeof value.label === 'string' && (value.clears === undefined || (Array.isArray(value.clears) && value.clears.every((name) => typeof name === 'string'))) && Object.keys(value).every((key) => key === 'label' || key === 'clears'), "{ label, clears? }, such as { label: 'Connect to another host', clears: ['address'] }"],
  initialFocus: oneOf(['cancel']),
  rules: [(value) => typeof value === 'boolean' || typeof value === 'string', "true, false, or a condition over each line's record, such as \"kind != 'waiting'\""],
  inputLabel: [(value) => value === false || typeof value === 'string' || isTrans(value), 'text, a <Trans i18nKey="..." />, or false for none shown'],
  items: [(value) => (typeof value === 'string' && wholePlaceholder(value) !== undefined) || (isObject(value) && !isLayoutNode(value) && typeof value.function === 'string' && (value.query === undefined || isObject(value.query)) && (value.body === undefined || isObject(value.body)) && (value.query === undefined || value.body === undefined) && Object.keys(value).every((key) => key === 'function' || key === 'query' || key === 'body')), "one slot holding a list, such as '{{@data.file.vms}}', or { function, query? } or { function, body? }, not both"],
  recordDefault: [(value) => typeof value === 'string' || (Array.isArray(value) && value.every((item) => typeof item === 'string' || typeof item === 'number')), "a record's key, a list of keys, or one slot holding them, such as '{{host_ids}}'"],
  countedShown: [(value) => typeof value === 'string' || isTrans(value) || isCountedText(value), "text, a <Trans i18nKey=\"...\" />, or a text for one and for any other count, such as { one: 'Import VM', other: 'Import # VMs' }"],
  requiredWhen: [(value) => typeof value === 'boolean' || typeof value === 'string', 'true, or a condition over the form, such as "@form.os_type = \'desktop\'"'],
  formChoices: [(value) => (Array.isArray(value) && value.every((item) => isChoice(item) || typeof item === 'string')) || (typeof value === 'string' && wholePlaceholder(value) !== undefined), "a list of choices, such as [{ id: 'sender', name: 'Own' }] or ['a@example.com'], or one slot holding them, such as '{{from_choices}}'"],
  functionChoices: [
    (value) => Array.isArray(value)
      ? value.every((item) => typeof item === 'string' || isChoice(item, 'Checklist')) && value.filter((item) => isObject(item) && !isLayoutNode(item) && item.coversAll === true).length <= 1
      : checks.formChoices[0](value) || (isObject(value) && !isLayoutNode(value) && typeof value.function === 'string' && (value.search === undefined || typeof value.search === 'string') && (value.searchFrom === undefined || (value.search !== undefined && Number.isInteger(value.searchFrom) && Number(value.searchFrom) >= 1)) && (value.searchLabel === undefined || (value.search !== undefined && typeof value.searchLabel === 'string')) && (value.searchPlaceholder === undefined || (value.search !== undefined && typeof value.searchPlaceholder === 'string')) && (value.query === undefined || checks.query[0](value.query)) && Object.keys(value).every((name) => ['function', 'query', 'search', 'searchFrom', 'searchLabel', 'searchPlaceholder'].includes(name))),
    "a list of choices, such as [{ id: 'sender', name: 'Own' }], with at most one coversAll choice, one slot holding them, or a function that answers them",
  ],
  fileSend: [
    (value) =>
      isObject(value) &&
      !isLayoutNode(value) &&
      typeof value.function === 'string' &&
      (value.path === undefined || typeof value.path === 'string') &&
      (value.query === undefined || checks.query[0](value.query)) &&
      (value.failed === undefined || (isObject(value.failed) && typeof value.failed.text === 'string' && (value.failed.link === undefined || typeof value.failed.link === 'string') && (value.failed.to === undefined || checks.address[0](value.failed.to)) && (value.failed.link === undefined) === (value.failed.to === undefined))) &&
      (value.when === undefined || (typeof value.when === 'string' && parseCondition(value.when).ok)) &&
      Object.keys(value).every((key) => ['function', 'path', 'query', 'failed', 'when'].includes(key)),
    "the function the file goes to, such as { function: 'apps', path: '/{{@data.answer.id}}/spreadsheet' }",
  ],
  actionFailure: oneOf(['below', 'before']),
  linkVia: [
    (value) => isObject(value) && !isLayoutNode(value) && typeof value.function === 'string' && (value.body === undefined || (isObject(value.body) && !isLayoutNode(value.body))) && Object.keys(value).every((key) => key === 'function' || key === 'body'),
    "a function it posts to as it is followed, such as { function: 'open-app', body: { app: '{{id}}' } }",
  ],
  focusWhen: [(value) => typeof value === 'boolean' || (typeof value === 'string' && parseCondition(value).ok), 'true, or a condition, such as "@data.answer.self = true"'],
  condition: [(value) => typeof value === 'string' && parseCondition(value).ok, "a condition, such as \"NOT @form.valid\" or \"@action.merge.running\""],
  shownLines: [(value) => typeof value === 'string' || isTrans(value) || (Array.isArray(value) && isTextLines(value)), "text, a <Trans i18nKey=\"...\" />, or lines of { when?, text }, such as [{ when: '@form.name:*', text: 'Its address: {{@data.slug.slug}}' }, { text: 'A name' }]"],
  textLines: [(value) => Array.isArray(value) && isTextLines(value), "lines of { when?, text }, such as [{ when: '@form.myself', text: '{{@data.me.email}}' }]"],
  submitLines: [(value) => typeof value === 'string' || isTrans(value) || isCountedText(value) || (Array.isArray(value) && isTextLines(value)), "text, a <Trans i18nKey=\"...\" />, a text for one and for any other count, or lines of { when?, text }, such as [{ when: '@form.sending', text: 'Adding…' }, { text: 'Add' }]"],
  formFailure: oneOf(['line']),
  pageFormFailure: oneOf(['line', 'group']),
  actionAsk: oneOf(['popover']),
  selectChoices: [
    (value) => Array.isArray(value) ? value.every((item) => isChoice(item, 'Select') || typeof item === 'string') : checks.functionChoices[0](value),
    "a list of choices, such as [{ id: 'sender', name: 'Own' }] or with pictures, such as [{ id: 'shop', name: 'Shop', images: ['/shots/shop.png'] }], one slot holding them, such as '{{from_choices}}', or a function that answers them, such as { function: 'app-users', search: 'q' }",
  ],
  idList: [(value) => (Array.isArray(value) && value.every((item) => typeof item === 'string' || typeof item === 'number')) || (typeof value === 'string' && wholePlaceholder(value) !== undefined), "a list of ids, such as ['signed'], or one slot holding one, such as '{{checked}}'"],
  inputType: oneOf(inputTypes),
  focusZone: oneOf(focusZones),
  noticeLevel: oneOf(focusNoticeLevels),
  panelSide: oneOf(['start', 'end']),
  names: [(value) => isObject(value) && !isLayoutNode(value) && Object.values(value).every((item) => typeof item === 'string'), "names by member, such as { caller: 'Caller' }"],
  share: [(value) => typeof value === 'number' && value >= 0 && value <= 1, 'a number from 0 to 1, a share of the picture'],
  wideShare: [(value) => typeof value === 'number' && value > 0 && value <= 1, 'a number above 0, up to 1, a share of the picture'],
  narrowPicture: oneOf(['pins', 'inline']),
  bannerTone: oneOf(['info', 'success', 'warning', 'danger']),
  query: [(value) => isObject(value) && !isLayoutNode(value) && Object.values(value).every((item) => item === null || ['string', 'number', 'boolean'].includes(typeof item)), "query parameters by name, such as { id: '{{id}}', from: '{{@form.from}}' }"],
  formColumns: [(value) => value === 1 || value === 2, '1 or 2'],
  tableColumns: [(value) => Array.isArray(value) && value.every(isTableColumn), "a list of field names or { name, priority }, such as ['title', { name: 'status', priority: 1 }]"],
  actionDisable: [
    isActionDisableList,
    "a list of conditions, such as [{ when: 'NOT isNull(unclear)', reason: 'Too vague: {{unclear}}', offer: 'clearer' }]",
  ],
  intro: [(value) => typeof value === 'string' || value === false, 'text, or false for none'],
  shownOrNone: [(value) => typeof value === 'string' || isTrans(value) || value === false || (Array.isArray(value) && isTextLines(value)), 'text, a <Trans i18nKey="..." />, or false for none'],
  inputWording: [
    (value) =>
      isObject(value) &&
      !isLayoutNode(value) &&
      Object.values(value).every((item) => isObject(item) && !isLayoutNode(item) && Object.entries(item).every(([name, text]) => ['label', 'help', 'empty'].includes(name) && (typeof text === 'string' || (name === 'label' && text === false)))),
    "wording by input name, such as { checked: { label: 'What you checked', help: '...', empty: 'Nothing to tick.' } }, a label false for none shown",
  ],
  rowButton: [
    (value) => (Array.isArray(value) ? value.length > 0 && value.every(isRowButtonChoice) : isRowButtonChoice(value)),
    "a button, such as { label: 'Open', to: { kind: 'record', resource: 'orders', key: '{{id}}' } } or { label: 'Report', href: '{{report_url}}' }, or a list of them",
  ],
}

/** Problems with one element's props and children against its block's spec. */
export const propProblems = (spec: BlockSpec, props: Record<string, LayoutValue>, childCount: number): string[] => {
  const allowed = Object.keys(spec.props)
  const unknown = Object.keys(props).filter((name) => !Object.hasOwn(spec.props, name)).map((name) => `unknown prop "${name}"; it takes ${allowed.join(', ')}`)
  const missing = Object.entries(spec.props).filter(([name, prop]) => prop.required && !Object.hasOwn(props, name)).map(([name]) => `"${name}" is required`)
  const wrong = Object.entries(props).flatMap(([name, value]) => {
    const prop = spec.props[name]
    if (!prop) return []
    const [test, expected] = checks[prop.kind]
    return test(value) ? [] : [`"${name}" must be ${expected}`]
  })
  const children = !spec.children && childCount > 0 ? ['takes no children'] : []
  return [...unknown, ...missing, ...wrong, ...children]
}

// The kinds of prop the client draws as one text or as lines of `{ when, text }`, each line's condition read where it draws
const lineKinds: ReadonlySet<Kind> = new Set(['shown', 'lines', 'shownLines', 'textLines', 'submitLines', 'shownOrNone'])

/** The props of a block of `type` the client draws as text or lines, by its spec, such as an `Action`'s `submit`. */
export const shownProps = (type: string) => Object.entries(blockSpecs[type]?.props ?? {}).flatMap(([name, spec]) => (lineKinds.has(spec.kind) ? [name] : []))
