import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Board drop', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@bikeshop.example', name: 'Pip', role: 'admin' })

// A quote's status is the database's, from its latest decision that was not withdrawn; a blocked quote stays in review
const quotes = resource('quotes')
  .table('quotes')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    title: f.text(),
    blocked: f.boolean(),
    status: f.enum(['review', 'approved', 'rejected', 'sent']).readOnly().filterable().sortable(),
  })
  .primaryKey((r) => r.id)

const decisions = resource('decisions')
  .table('decisions')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    quote_id: f.integer().filterable(),
    verdict: f.enum(['reopen', 'approve', 'reject']),
    withdrawn: f.boolean(),
  })
  .primaryKey((r) => r.id)

const quotesView = view<typeof quotes>('quotes')
  .title((r) => r.title)
  .fields((r) => ({ status: r.status.valueColors({ sent: 'blue' }) }))
  .list((r, d) => ({ columns: [r.title, r.status], displays: [d.board({ by: r.status })], default: 'board', drag: { board: { calls: { review: { call: 'reopen', undo: 'withdraw' }, approved: { call: 'approve', undo: 'withdraw' }, rejected: { call: 'reject', undo: 'withdraw' } } } } }))

type Row = Record<string, unknown>

const statusOf = (quote: Row, decided: Row[]) => {
  const latest = decided.filter((decision) => String(decision.quote_id) === String(quote.id) && !decision.withdrawn).at(-1)
  if (latest?.verdict === 'reject') return 'rejected'
  if (latest?.verdict === 'approve' && !quote.blocked) return 'approved'
  return 'review'
}

// What a database trigger would do: a decision written sets its quote's status again. The API gives integer keys as text
const afterWrite = (name: string, row: Row, rows: Record<string, Row[]>) => {
  if (name !== 'decisions') return
  const quote = rows.quotes!.find((entry) => String(entry.id) === String(row.quote_id))!
  quote.status = statusOf(quote, rows.decisions!)
  delete quote.etag
}

// The API functions the drops call: each records a decision on the quote, which `withdraw` takes back
const verdicts: Record<string, string> = { reopen: 'reopen', approve: 'approve', reject: 'reject' }

const Shop = () => {
  const [api] = useState(() => {
    const base = fakeApi({
      resources: [quotes.toModel(), decisions.toModel()],
      views: [quotesView.toModel()],
      rows: {
        quotes: [
          { id: 1, title: 'Winter service for Emma', blocked: false, status: 'review' },
          { id: 2, title: 'New wheels for Sam', blocked: true, status: 'review' },
          { id: 3, title: 'Brake pads for Jo', blocked: false, status: 'rejected' },
          { id: 4, title: 'Frame repair for Lee', blocked: false, status: 'sent' },
        ],
        decisions: [{ id: 1, quote_id: 3, verdict: 'reject', withdrawn: false }],
      },
      afterWrite,
    })
    const invoke = async (name: string, { body }: InvokeOptions = {}) => {
      const { key } = body as { key: number }
      if (name === 'withdraw') {
        const decided = (await base.client.list('decisions', { filter: `quote_id = ${key}` })).items.filter((decision) => !decision.withdrawn).at(-1)!
        await base.client.update('decisions', decided.id as number, { withdrawn: true }, '*')
        return {}
      }
      await base.client.create('decisions', { quote_id: key, verdict: verdicts[name], withdrawn: false })
      return {}
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/quotes" workspace="Pip's bike shop" />
    </div>
  )
}

export const Quotes: StoryObj = { name: 'A board whose drops record a decision', render: () => <Shop /> }

const column = (canvas: ReturnType<typeof within>, name: string) => canvas.findByRole('region', { name: new RegExp(`^${name}, \\d+$`) })
const titles = (region: HTMLElement) => within(region).queryAllByRole('link').map((link) => link.textContent)
const announced = (text: string) => waitFor(() => expect(within(document.body).getByText(text, { exact: false, ignore: 'a, a *' })).toBeInTheDocument())

// Space picks the card up, each right arrow moves it a column, and Space drops it
const moveRight = async (card: HTMLElement, columns: string[]) => {
  card.focus()
  await userEvent.keyboard(' ')
  await announced('is over ')
  for (const name of columns) {
    await userEvent.keyboard('{ArrowRight}')
    await announced(`is over ${name}.`)
  }
  await userEvent.keyboard(' ')
}

export const QuotesChecks: StoryObj = {
  ...Quotes,
  name: 'A board whose drops record a decision, moved with the keyboard (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const review = await column(canvas, 'review')
    const approved = await column(canvas, 'approved')
    await waitFor(() => expect(titles(review)).toEqual(['Winter service for Emma', 'New wheels for Sam']))
    // The drop's function records the decision, and the card lands where its status now puts it
    await moveRight(within(review).getByRole('link', { name: /Winter service/ }), ['approved'])
    expect(await within(document.body).findByText('Moved to approved')).toBeInTheDocument()
    await waitFor(() => expect(titles(approved)).toEqual(['Winter service for Emma']))
    // Undo calls the column's undo function, withdrawing the decision
    await userEvent.click(within(document.body).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(titles(review)).toEqual(['Winter service for Emma', 'New wheels for Sam']))
    // A blocked quote stays in review though approved
    await moveRight(within(review).getByRole('link', { name: /New wheels/ }), ['approved'])
    expect(await within(document.body).findByText('Saved, still in review')).toBeInTheDocument()
    await waitFor(() => expect(titles(review)).toEqual(['Winter service for Emma', 'New wheels for Sam']))
    // A column the drop calls no function for takes no card
    const rejected = await column(canvas, 'rejected')
    await moveRight(within(rejected).getByRole('link', { name: /Brake pads/ }), ['sent'])
    await announced('Brake pads for Jo was put back.')
    expect(titles(rejected)).toEqual(['Brake pads for Jo'])
    expect(titles(await column(canvas, 'sent'))).toEqual(['Frame repair for Lee'])
  },
}
