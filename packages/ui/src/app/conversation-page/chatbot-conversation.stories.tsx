import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { fakeRelay } from '../testing/fake-relay'

const meta = { title: 'Record page/Conversation page/Chatbot', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// A case agents and a bot talk about: the bot's tool calls show between the messages, and its suggestions as cards with
// buttons under its own, next to mentions of colleagues

const cases = resource('cases').table('cases').fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text().sortable() }).primaryKey((r) => r.id)

const messages = resource('messages')
  .table('messages')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    case_id: f.relation('cases').filterable(),
    author_id: f.text().readOnly(),
    body: f.text(),
    mentions: f.json().optional(),
    sent_at: f.timestamp().readOnly().sortable(),
  })
  .primaryKey((r) => r.id)
  .author((r) => r.author_id)
  .live()

const toolCalls = resource('tool_calls')
  .table('tool_calls')
  .fields({
    id: f.integer().readOnly(),
    case_id: f.relation('cases').filterable(),
    tool: f.text(),
    called_at: f.timestamp().sortable(),
    state: f.enum(['running', 'done', 'error']),
    input: f.json().optional(),
    output: f.json().optional(),
  })
  .primaryKey((r) => r.id)
  .live()

const customers = resource('customers').table('customers').fields({ id: f.integer().readOnly().filterable(), name: f.text(), phone: f.text() }).primaryKey((r) => r.id)

const suggestions = resource('suggestions')
  .table('suggestions')
  .fields({ id: f.integer().readOnly(), message_id: f.relation('messages').filterable(), title: f.text(), customer_id: f.relation('customers').optional(), state: f.enum(['open', 'confirmed', 'dismissed']), reason: f.text().optional() })
  .primaryKey((r) => r.id)
  .live()

const casesView = view<typeof cases>('cases')
  .names({ singular: 'Case', plural: 'Cases' })
  .title((r) => r.title)
  .record({
    conversation: {
      resource: 'messages',
      field: 'case_id',
      sender: 'author_id',
      time: 'sent_at',
      text: 'body',
      mentions: 'mentions',
      calls: { resource: 'tool_calls', field: 'case_id', name: 'tool', time: 'called_at', status: 'state', input: 'input', result: 'output' },
      cards: { resource: 'suggestions', field: 'message_id', fields: ['customer_id', 'customer_id.phone', 'reason'], tone: 'state', actions: ['confirm', 'dismiss'] },
    },
  })
const messagesView = view<typeof messages>('messages').nav({ hidden: true })
const customersView = view<typeof customers>('customers').title((r) => r.name)
const toolCallsView = view<typeof toolCalls>('tool_calls')
  .nav({ hidden: true })
  .fields((r) => ({ state: r.state.valueLabels({ running: 'Running', done: 'Done', error: 'Failed' }) }))
const suggestionsView = view<typeof suggestions>('suggestions')
  .nav({ hidden: true })
  .title((r) => r.title)
  .fields((r) => ({ state: r.state.label('Status').valueLabels({ open: 'To confirm', confirmed: 'Confirmed', dismissed: 'Dismissed' }).valueColors({ open: 'amber', confirmed: 'green', dismissed: 'neutral' }) }))
  .actions((a) => [
    a.update('confirm', { label: 'Yes, that is right', when: "state = 'open'", set: { state: 'confirmed' } }),
    a.update('dismiss', { label: 'No', when: "state = 'open'", inputs: (i) => [i.text('reason', { label: 'Who is it?' })], set: { state: 'dismissed', reason: '{{reason}}' } }),
  ])

const acme = { id: 'org-acme', name: 'Acme', slug: 'acme' }

const session = (): AuthSession => {
  const base = createStaticSession('story-token', { id: 'u-maya', email: 'maya@acme.example', name: 'Maya Jansen', role: 'user' })
  return {
    ...base,
    status: async () => ({ ...(await base.status()), organizations: { create: 'everyone', roles: [] } }),
    organizations: {
      ...base.organizations,
      current: async () => ({ organization: acme, role: 'member', appRoles: [], memberId: 'm-maya', globalRoles: [] }),
      list: async () => [acme],
      people: async () => [
        { id: 'u-maya', name: 'Maya Jansen' },
        { id: 'u-sam', name: 'Sam Okafor' },
        { id: 'bot', name: 'Call assistant' },
      ],
    },
  }
}

// Today at a time of day, so the messages fall on one day whenever the story runs
const today = (hours: number, minutes: number) => {
  const at = new Date()
  at.setHours(hours, minutes, 0, 0)
  return at.toISOString()
}

const rows = () => ({
  cases: [{ id: 1, title: 'Incoming call' }],
  messages: [
    { id: 1, case_id: 1, author_id: 'u-maya', body: '@Sam Okafor do you know this number?', mentions: ['u-sam'], sent_at: today(0, 1) },
    { id: 2, case_id: 1, author_id: 'bot', body: 'The number is in the customer list.', mentions: [], sent_at: today(0, 3) },
  ],
  customers: [{ id: 7, name: 'John Smith', phone: '+31 20 123 4567' }],
  tool_calls: [{ id: 1, case_id: 1, tool: 'find_customer', called_at: today(0, 2), state: 'done', input: { phone: '+31 20 123 4567' }, output: { name: 'John', company: 'Company X' } }],
  suggestions: [{ id: 1, message_id: 2, title: 'This is John from Company X', customer_id: 7, state: 'open', reason: null }],
})

/** The rows the fake server holds and the page's relay, so a play can add to the conversation as the bot does. */
let stored: Record<string, Array<Record<string, unknown>>> = {}
const relay = fakeRelay()
const post = (name: string, row: Record<string, unknown>) => {
  stored[name]!.push(row)
  relay.push([{ resource: name, key: String(row.id), operation: 'create' }])
}

const Chat = () => {
  const [client] = useState(() => {
    const created = fakeApi({
      resources: [cases.toModel(), messages.toModel(), customers.toModel(), toolCalls.toModel(), suggestions.toModel()],
      views: [casesView.toModel(cases.toModel()), messagesView.toModel(), customersView.toModel(customers.toModel()), toolCallsView.toModel(), suggestionsView.toModel()],
      rows: rows(),
      relay,
      // Like the server, a create stamps a message's author and time
      beforeWrite: (name, row) => {
        if (name === 'messages' && !row.sent_at) Object.assign(row, { author_id: 'u-maya', sent_at: new Date().toISOString() })
      },
    })
    stored = created.rows
    return created.client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session()} initialUrl="/cases/1" workspace="Acme" />
    </div>
  )
}

/** A mention, a tool call between the messages, and a card whose buttons run its record's actions. */
export const ChatbotConversation: StoryObj = { name: 'A chatbot with tool calls and a card with buttons', render: () => <Chat /> }

const cardOf = async (canvasElement: HTMLElement, title: string) => (await within(await within(canvasElement).findByRole('log')).findByText(title)).closest<HTMLElement>('[data-card]')!

// Dialogs open over the page, outside the story's root
const screen = within(document.body)

export const ChatbotChecks: StoryObj = {
  ...ChatbotConversation,
  name: 'A chatbot conversation from a mention to a confirmed card (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const log = await canvas.findByRole('log')
    // The call shows between the messages and opens to what it took and gave
    const call = await within(log).findByRole('button', { name: /find_customer/ })
    const lines = [...log.querySelectorAll('[data-message], [data-tool-call]')].map((line) => line.getAttribute('data-message') ?? 'call')
    expect(lines).toEqual(['1', 'call', '2'])
    await userEvent.click(call)
    expect(within(log).getByText(/"company": "Company X"/)).toBeVisible()

    // Maya mentions a colleague
    const box = canvas.getByRole('combobox', { name: 'Message' })
    await userEvent.type(box, 'Can you check, @sa')
    await userEvent.click(within(await canvas.findByRole('listbox', { name: 'People to mention' })).getByRole('option', { name: 'Sam Okafor' }))
    await userEvent.type(box, '{Enter}')
    await waitFor(() => expect(stored.messages!.at(-1)).toMatchObject({ body: expect.stringContaining('@Sam Okafor'), mentions: ['u-sam'] }))

    // The bot calls a tool, which shows running and then done, and replies with a card
    const now = Date.now()
    post('tool_calls', { id: 2, case_id: 1, tool: 'read_contract', called_at: new Date(now + 1000).toISOString(), state: 'running', input: { company: 'Company X' }, output: null })
    const running = await within(log).findByRole('button', { name: /read_contract/ })
    expect(running).toHaveTextContent('Running')
    Object.assign(stored.tool_calls!.find((row) => row.id === 2)!, { state: 'done', output: { plan: 'Gold' } })
    relay.push([{ resource: 'tool_calls', key: '2', operation: 'update' }])
    await waitFor(() => expect(within(log).getByRole('button', { name: /read_contract/ })).toHaveTextContent('Done'))
    post('suggestions', { id: 2, message_id: 20, title: 'Offer the Gold plan renewal', customer_id: null, state: 'open', reason: null })
    post('messages', { id: 20, case_id: 1, author_id: 'bot', body: 'Their contract ends this month.', mentions: [], sent_at: new Date(now + 2000).toISOString() })
    await cardOf(canvasElement, 'Offer the Gold plan renewal')

    // Maya confirms the first card: its action runs, its buttons go and it shows the outcome
    const card = within(await cardOf(canvasElement, 'This is John from Company X'))
    expect(card.getByText('To confirm')).toBeVisible()
    // A relation shows as the record it points at, and a path through it as that record's own field
    expect(await card.findByRole('link', { name: 'John Smith' })).toHaveAttribute('href', expect.stringMatching(/\/customers\/7$/))
    expect(await card.findByText('+31 20 123 4567')).toBeVisible()
    await userEvent.click(card.getByRole('button', { name: /^Yes, that is right/ }))
    expect(await card.findByText('Confirmed')).toBeVisible()
    await waitFor(() => expect(card.queryByRole('button')).toBeNull())
    expect(stored.suggestions!.map((row) => row.state)).toEqual(['confirmed', 'open'])

    // The bot withdraws its other card, which shows so as the live update tells of it
    Object.assign(stored.suggestions!.find((row) => row.id === 2)!, { state: 'dismissed', reason: 'Already renewed' })
    relay.push([{ resource: 'suggestions', key: '2', operation: 'update' }])
    const withdrawn = within(await cardOf(canvasElement, 'Offer the Gold plan renewal'))
    expect(await withdrawn.findByText('Already renewed')).toBeVisible()
    expect(withdrawn.queryByRole('button')).toBeNull()
  },
}

export const CardDialogChecks: StoryObj = {
  ...ChatbotConversation,
  name: "A card's dialog stays open while a message arrives (checks)",
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const card = within(await cardOf(canvasElement, 'This is John from Company X'))
    await userEvent.click(card.getByRole('button', { name: /^No/ }))
    const answer = await screen.findByRole('textbox', { name: 'Who is it?' })
    await userEvent.type(answer, 'Jane, ')
    post('messages', { id: 21, case_id: 1, author_id: 'u-sam', body: 'I am on it', mentions: [], sent_at: new Date().toISOString() })
    await waitFor(() => expect(within(canvasElement).getByText('I am on it')).toBeInTheDocument())
    await userEvent.type(screen.getByRole('textbox', { name: 'Who is it?' }), 'his colleague')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'No' }))
    expect(await card.findByText('Dismissed')).toBeVisible()
    expect(card.getByText('Jane, his colleague')).toBeVisible()
  },
}

// A finger's tap on a point, through the browser's own input (scripts/play-tests/touch-input.mjs), done once the page handled its click: what the click hit
const tap = async (element: Element) => {
  const box = element.getBoundingClientRect()
  const clicked = new Promise<EventTarget | null>((resolve) => window.addEventListener('click', ({ target }) => setTimeout(() => resolve(target)), { once: true }))
  await (window as unknown as { pbPress: (at: { x: number; y: number; ms: number }) => Promise<void> }).pbPress({ x: box.left + 8, y: box.top + 8, ms: 60 })
  return clicked
}

export const TouchChecks: StoryObj = {
  ...ChatbotConversation,
  name: "By touch, a tap in a card's dialog leaves the message's actions closed (checks)",
  tags: ['play', 'touch', 'phone', '!dev'],
  parameters: { viewport: { options: { phone: { name: 'Phone 390', styles: { width: '390px', height: '844px' }, type: 'mobile' } } } },
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const card = within(await cardOf(canvasElement, 'This is John from Company X'))
    await userEvent.click(card.getByRole('button', { name: /^No/ }))
    const dialog = await screen.findByRole('dialog')
    // Risen into place, so the tap lands on its title
    await waitFor(() => expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(window.innerHeight, 0))
    const title = within(dialog).getByRole('heading')
    expect(await tap(title)).toBe(title)
    expect(screen.getAllByRole('dialog')).toEqual([dialog])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // The message itself still opens its actions
    await tap(within(canvasElement).getByText('The number is in the customer list.'))
    expect(await screen.findByRole('dialog', { name: 'Message from Call assistant' })).toBeVisible()
  },
}
