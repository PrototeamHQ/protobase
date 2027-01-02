import { describe, expect, it } from 'vitest'
import * as pageForm from '../page-form'
import * as built from '../blocks'
import * as lists from '../list-blocks'
import { blockSpecs } from '../block-specs'
import { DataColumn, DataTable } from '../data-table'
import { Details, Summary } from '../details'
import { Call } from '../call'
import { Diff } from '../diff'
import { FocusActions, FocusNotice, FocusPage, FocusPanel, FocusSlot } from '../focus'
import { InPlaceForm } from '../in-place-form'
import { SearchPicker } from '../search-picker'
import { ShownFile } from '../shown-file'
import { Banner } from '../banner'
import { CodeBlock, CopyButton } from '../copy-blocks'
import { Menu, MenuDivider } from '../menu'
import { ActionGroup } from '../action-group'
import { ImageOverlay, Pin } from '../image-overlay'
import { ProgressSteps } from '../progress-steps'
import { LogStream } from '../log-stream'
import { Refresh } from '../refresh'
import { StepUp } from '../step-up'
import { Reveal } from '../reveal'
import { Close, Open } from '../open-blocks'
import { Box, Button, Column, Divider, Email, Row, Text } from '../elements'
import { CardAmount, CardCode, CardDots, CardFavorite, CardFlags, CardFooter, CardMeta, CardPicture, CardSubtitle, CardTitle } from '../card-blocks'
import { DisplaySwitch, FilterChips, ListCards, ListChart, ListDisplay, ListFilters, ListHeader, ListPage, ListSearch, ListTable, SortMenu, listPageBlockTypes } from '../list-page-blocks'
import { IncomingRecords, RecordActions, RecordColumns, RecordMain, RecordNotices, RecordPage, RecordSidebar, RecordSummary, RecordTitle, SaveControls, Timestamps, recordPageBlockTypes } from '../record-page-blocks'
import { SelectInput } from '../page-params'
import { Dialog } from '../dialog'
import * as create from '../create-page'
import { ItemsInput } from '../items-input'
import { Checklist, ChoiceButton, Confirm, Errors, FunctionCall, FunctionData, Input, RecordInput, Segmented, Select, TypedConfirm } from '../form-inputs'
import * as fields from '../inline-fields'
import type { LayoutNode } from '../node'
import { Trans } from '../translations'
import { renderText } from './render-text'

const text = Text({ children: 'Inside' })

// One element of each built-in block, as a page would hold it
const samples: Record<string, LayoutNode> = {
  Page: built.Page({ title: 'Home', children: text }),
  Grid: built.Grid({ children: text }),
  Card: built.Card({ title: 'Totals', children: text }),
  Stat: built.Stat({ label: 'Open', resource: 'tasks', filter: "state = 'open'" }),
  RecordCard: built.RecordCard({ resource: 'tasks', recordKey: '1', children: text }),
  Field: built.Field({ source: 'title' }),
  Table: built.Table({ resource: 'tasks', title: 'Tasks' }),
  CardRow: built.CardRow({ resource: 'tasks', children: text }),
  RecordRow: built.RecordRow({ resource: 'tasks', filter: "state = 'open'" }),
  RecordCards: built.RecordCards({ resource: 'tasks' }),
  Chart: built.Chart({ resource: 'tasks', groupBy: 'state', title: 'By state' }),
  Timeline: built.Timeline({ resource: 'tasks', lane: 'owner', bar: 'id', start: 'started_at', end: 'ended_at', color: 'state', title: 'Work' }),
  Graph: built.Graph({ nodes: 'tasks', edges: 'links', source: 'from_id', target: 'to_id', label: 'title', fallback: text }),
  Progress: built.Progress({ label: 'Done', value: 40 }),
  ModalForm: built.ModalForm({ mode: 'create', label: 'New task', fields: ['title'] }),
  Thread: built.Thread({ resource: 'messages', sender: 'author', time: 'sent_at', text: 'body' }),
  Composer: built.Composer({ resource: 'messages', field: 'body', placeholder: 'Write a message' }),
  Image: built.Image({ function: 'map', alt: 'The system map' }),
  Action: built.Action({ name: 'approve', label: 'Approve' }),
  Show: built.Show({ when: "state = 'open'", children: text }),
  Switch: built.Switch({ children: built.Match({ when: "state = 'open'", children: text }) }),
  Match: built.Match({ when: "state = 'open'", children: text }),
  Link: built.Link({ href: 'https://example.com', children: 'Example' }),
  Tabs: built.Tabs({ children: built.Tab({ name: 'one', label: 'One', children: text }) }),
  Tab: built.Tab({ name: 'one', label: 'One', children: text }),
  Settings: built.Settings({ resource: 'preferences', title: 'Preferences' }),
  SelectInput: SelectInput({ source: 'window', label: 'Window', choices: [{ id: '7d', name: 'Last 7 days' }], defaultValue: '7d' }),
  Users: built.Users({}),
  Profile: built.Profile({}),
  Password: built.Password({}),
  Passkeys: built.Passkeys({}),
  TwoFactor: built.TwoFactor({}),
  ConnectedAccounts: built.ConnectedAccounts({}),
  PersonalMail: built.PersonalMail({}),
  Connections: built.Connections({}),
  Devices: built.Devices({}),
  ConnectedApps: built.ConnectedApps({}),
  PersonalAccessTokens: built.PersonalAccessTokens({}),
  DeleteAccount: built.DeleteAccount({}),
  AnalyticsConsent: built.AnalyticsConsent({}),
  Box: Box({ children: text }),
  Row: Row({ children: text }),
  Column: Column({ children: text }),
  Text: text,
  Trans: Trans({ i18nKey: 'today.title' }),
  Email: Email({ children: text }),
  Button: Button({ href: 'https://example.com', children: 'Open' }),
  Divider: Divider({}),
  RelatedList: lists.RelatedList({ reference: 'claims', target: 'task_id', children: lists.RecordRepeater({ children: text }) }),
  LinkedRecords: lists.LinkedRecords({ source: 'tag_ids', reference: 'tags', children: lists.RecordRepeater({ children: text }) }),
  FieldItems: lists.FieldItems({ source: 'labels', children: lists.RecordRepeater({ children: text }) }),
  RecordRepeater: lists.RecordRepeater({ children: text }),
  DataTable: DataTable({ children: DataColumn({ label: 'Name', children: text }) }),
  DataColumn: DataColumn({ label: 'Name', children: text }),
  LinkedRecord: lists.LinkedRecord({ source: 'worker_id', reference: 'workers', empty: 'Nobody' }),
  Details: Details({ children: [Summary({ children: 'More' }), text] }),
  Summary: Summary({ children: 'More' }),
  TextField: fields.TextField({ source: 'title' }),
  NumberField: fields.NumberField({ source: 'hours' }),
  DateField: fields.DateField({ source: 'due_on' }),
  DateRangeField: fields.DateRangeField({ source: 'due_on', to: 'due_on' }),
  BooleanField: fields.BooleanField({ source: 'done' }),
  UrlField: fields.UrlField({ source: 'website' }),
  ChipField: fields.ChipField({ source: 'state' }),
  Diff: Diff({ source: 'patch' }),
  Dialog: Dialog({ title: 'Send', children: text }),
  FunctionData: FunctionData({ name: 'preview', function: 'send-preview', children: text }),
  Input: Input({ name: 'to', label: 'To', defaultValue: 'a@example.com' }),
  Select: Select({ name: 'from', label: 'From', choices: [{ id: 'a', name: 'A' }], defaultValue: 'a' }),
  Segmented: Segmented({ name: 'signature', label: 'Signature', choices: '{{choices}}' }),
  Errors: Errors({}),
  CardTitle: CardTitle({ source: 'title', badge: 'state' }),
  CardSubtitle: CardSubtitle({ source: 'title' }),
  CardAmount: CardAmount({ sources: ['hours'] }),
  CardCode: CardCode({ source: 'patch' }),
  CardMeta: CardMeta({ sources: ['due_on'] }),
  CardFlags: CardFlags({ sources: ['done'] }),
  CardFooter: CardFooter({ sources: ['state', 'hours'] }),
  CardPicture: CardPicture({}),
  CardFavorite: CardFavorite({}),
  CardDots: CardDots({}),
  ListPage: ListPage({ children: ListHeader({}) }),
  ListHeader: ListHeader({}),
  ListSearch: ListSearch({}),
  ListFilters: ListFilters({}),
  FilterChips: FilterChips({}),
  SortMenu: SortMenu({}),
  DisplaySwitch: DisplaySwitch({}),
  ListChart: ListChart({}),
  ListDisplay: ListDisplay({}),
  ListTable: ListTable({}),
  ListCards: ListCards({}),
  RecordPage: RecordPage({ children: RecordTitle({}) }),
  RecordTitle: RecordTitle({}),
  RecordNotices: RecordNotices({}),
  RecordColumns: RecordColumns({ children: RecordMain({}) }),
  RecordMain: RecordMain({}),
  RecordSidebar: RecordSidebar({ children: RecordActions({}) }),
  SaveControls: SaveControls({}),
  RecordActions: RecordActions({}),
  RecordSummary: RecordSummary({}),
  Timestamps: Timestamps({}),
  IncomingRecords: IncomingRecords({}),
  CreatePage: create.CreatePage({ title: 'New task', children: text }),
  FieldInput: create.FieldInput({ source: 'title', label: 'Title' }),
  EditField: create.EditField({ source: 'title', label: 'Title' }),
  Section: create.Section({ title: 'The task', children: text }),
  Steps: create.Steps({ children: create.Step({ name: 'who', label: 'Who', children: text }) }),
  Step: create.Step({ name: 'who', label: 'Who', children: text }),
  FileInput: create.FileInput({ name: 'sheet', function: 'read-sheet', label: 'Sheet', children: text }),
  Connect: create.Connect({ name: 'code', function: 'install-url', label: 'Connect the code host', children: text }),
  Form: pageForm.Form({ submit: 'Add', call: 'add-user', children: Input({ name: 'email', label: 'Email', type: 'email' }) }),
  Answered: pageForm.Answered({ title: 'Added', children: text }),
  AnswerAgain: pageForm.AnswerAgain({ label: 'Add another user' }),
  CreateCount: create.CreateCount({ name: 'count', label: 'How many', max: 20 }),
  Created: create.Created({ title: 'Machine created', children: text }),
  FocusPage: FocusPage({ label: 'Review', children: text }),
  FocusSlot: FocusSlot({ zone: 'state', children: text }),
  FocusActions: FocusActions({ names: ['approve'] }),
  FocusNotice: FocusNotice({ level: 'info', children: text }),
  FocusPanel: FocusPanel({ name: 'details', title: 'Details', children: text }),
  SearchPicker: SearchPicker({ resource: 'tasks', label: 'title' }),
  ShownFile: ShownFile({ source: 'report', children: text }),
  InPlaceForm: InPlaceForm({ resource: 'tasks', submit: 'Add task', fields: ['title'] }),
  Call: Call({ function: 'meeting', query: { meeting: '{{id}}' } }),
  CodeBlock: CodeBlock({ source: 'title' }),
  CopyButton: CopyButton({ value: 'npx protobase init' }),
  Menu: Menu({ label: 'Connect', children: built.Link({ href: 'https://example.com', children: 'Docs' }) }),
  MenuDivider: MenuDivider({}),
  ActionGroup: ActionGroup({ children: text }),
  ProgressSteps: ProgressSteps({ source: 'labels' }),
  ImageOverlay: ImageOverlay({ src: '/meter.svg', alt: 'A meter', children: Pin({ x: 0.5, y: 0.5, width: 0.4, label: 'Reading', children: text }) }),
  Pin: Pin({ x: 0.5, y: 0.5, width: 0.4, label: 'Reading', children: text }),
  Banner: Banner({ tone: 'warning', title: 'Test payments', children: text }),
  Refresh: Refresh({ every: 5, when: "state = 'open'", children: text }),
  LogStream: LogStream({ function: 'build-log', title: 'Build log' }),
  TypedConfirm: TypedConfirm({ name: 'confirm', label: 'Type the app’s name', value: 'shop' }),
  ChoiceButton: ChoiceButton({ name: 'plan', value: '{{id}}', label: 'Choose' }),
  FunctionCall: FunctionCall({ name: 'session', function: 'connect', label: 'Connect', body: { password: '{{@form.password}}' }, children: text }),
  Checklist: Checklist({ name: 'checked', label: 'Confirm each', choices: ['Tests pass', 'Docs updated'], defaultValue: ['Tests pass'] }),
  ItemsInput: ItemsInput({ name: 'vms', label: 'VMs', items: '{{vms}}', children: Input({ name: 'name', label: 'Name' }) }),
  RecordInput: RecordInput({ name: 'host_ids', label: 'Hosts', resource: 'tasks', multiple: true }),
  Confirm: Confirm({ name: 'key_ok', label: 'This is the host’s key' }),
  Reveal: Reveal({ field: 'secret', label: 'Reveal the key' }),
  Open: Open({ name: 'address', label: 'Change address' }),
  Close: Close({ name: 'address', label: 'Cancel' }),
  StepUp: StepUp({ minutes: 10, children: text }),
}

// Errors are those a form collects as someone answers it, which a text has none of; a card's picture, favourite button
// and dots have no text either, nor a list page's or a record page's blocks, which draw the page's state, and a focus
// page's bar actions are the record's, which its text lists elsewhere; a menu's divider parts its list on screen alone
const drawn = Object.entries(samples).filter(([type]) => !['Errors', 'CardPicture', 'CardFavorite', 'CardDots', 'FocusActions', 'MenuDivider'].includes(type) && !listPageBlockTypes.has(type) && !recordPageBlockTypes.has(type))

// The record field components and a FieldItems read, which the text has where the tree sits in one
const record = { title: 'Fix the brakes', hours: 3, due_on: '2026-02-15', done: true, website: 'https://example.com', state: 'open', labels: ['urgent'], patch: '@@ -1 +1 @@\n-open\n+done' }

describe('text forms', () => {
  it('has a sample of every registered block', () => {
    expect(Object.keys(samples).sort()).toEqual(Object.keys(blockSpecs).sort())
  })

  it.each(drawn)('renders %s to Markdown', (_, node) => {
    expect(renderText(node, { record })).not.toBe('')
  })

  it('links a data block to the list its filter finds', () => {
    expect(renderText(samples.RecordRow!)).toBe("### [tasks](/tasks?filter=state+%3D+%27open%27)")
    expect(renderText(samples.Stat!)).toBe("**[Open](/tasks?filter=state+%3D+%27open%27)**")
  })

  it('heads a page, its tabs and its cards by level', () => {
    expect(renderText(built.Page({ title: 'Home', description: 'All of it', children: built.Tabs({ children: built.Tab({ name: 'a', label: 'A', children: samples.Card! }) }) }))).toBe(
      '# Home\n\nAll of it\n\n## A\n\n### Totals\n\nInside',
    )
  })

  it("reads a create form as its heading, sections and the fields it asks for, with the record's values where it has one", () => {
    const form = create.CreatePage({
      title: 'New task',
      children: [create.Section({ title: 'The task', help: 'What is to be done', children: [create.FieldInput({ source: 'title' }), create.FieldInput({ source: 'hours', label: 'Hours' })] })],
    })
    expect(renderText(form, { fields: { title: { label: 'Title' } } })).toBe('# New task\n\n## The task\n\nWhat is to be done\n\n**Title**\n\n**Hours**')
    expect(renderText(form, { record, fields: { title: { label: 'Title' } } })).toBe('# New task\n\n## The task\n\nWhat is to be done\n\n**Title**: Fix the brakes\n\n**Hours**: 3')
    expect(renderText(create.Steps({ children: [create.Step({ name: 'who', label: 'Who', children: 'A' }), create.Step({ name: 'when', label: 'When', children: 'B' })] }))).toBe('## Who\n\nA\n\n## When\n\nB')
  })

  it('puts a block’s actions under its heading', () => {
    const card = built.Card({ title: 'Totals', actions: [built.Action({ name: 'approve', label: 'Approve' })], children: text })
    expect(renderText(card)).toBe('### Totals\n\nApprove\n\nInside')
  })
})
