import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Page, RecordCards, RecordRow, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Card spacing', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@homes.example', name: 'Pip', role: 'admin' })

const homes = resource('homes')
  .table('homes')
  .fields({ id: f.integer().readOnly().filterable().sortable(), address: f.text(), rent: f.decimal({ precision: 10, scale: 2 }) })
  .primaryKey((r) => r.id)

// Cards of at least 360px with 24px between them, wherever the display's cards draw
const homesView = view<typeof homes>('homes')
  .title((r) => r.address)
  .names({ singular: 'Home', plural: 'Homes' })
  .list((r, d) => ({ columns: [r.address, r.rent], displays: [d.cards({ title: r.address, meta: [r.rent] }, { minWidth: 360, gap: 24 })], default: 'cards' }))

const rows = Array.from({ length: 12 }, (_, index) => ({ id: index + 1, address: `Tuinstraat ${index + 1}`, rent: String(1200 + index * 25) }))

// A row and carousels that space their cards their own way, and a row that keeps the display's spacing
const spaced = page(
  'spaced',
  Page({
    title: 'Spaced',
    children: [
      RecordRow({ title: 'Own spacing', resource: 'homes', minWidth: 300, gap: 8 }),
      RecordRow({ title: "The display's spacing", resource: 'homes' }),
      RecordCards({ title: 'Carousel', resource: 'homes', layout: 'carousel', cardWidth: '1/4', minWidth: 280, gap: 4 }),
      RecordCards({ title: 'Stack', resource: 'homes', limit: 2, gap: 32 }),
    ],
  }),
)

const Homes = ({ url }: { url: string }) => {
  const [api] = useState(() => fakeApi({ resources: [homes.toModel()], views: [homesView.toModel(homes.toModel())], pages: [spaced.toModel()], rows: { homes: rows } }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl={url} workspace="Homes" />
    </div>
  )
}

// The space between two cards side by side, and between two stacked
const across = (first: Element, second: Element) => second.getBoundingClientRect().left - first.getBoundingClientRect().right
const down = (first: Element, second: Element) => second.getBoundingClientRect().top - first.getBoundingClientRect().bottom
const cardsOf = async (list: HTMLElement) => (await within(list).findAllByRole('link', { name: /Tuinstraat/ })).map((link) => link.closest('li')!)

export const ListCards: StoryObj = { name: "A list's cards, spaced by its display", render: () => <Homes url="/homes" /> }

export const ListCardsChecks: StoryObj = {
  ...ListCards,
  name: "A list's cards, spaced by its display (checks)",
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const list = await within(canvasElement).findByRole('list', { name: 'Homes' })
    const cards = await cardsOf(list)
    const width = list.getBoundingClientRect().width
    // As many cards of at least 360px with 24px gaps as the list's width holds
    const columns = Math.max(1, Math.floor((width + 24) / (360 + 24)))
    await waitFor(() => expect(cards[0]!.getBoundingClientRect().width).toBeCloseTo((width - (columns - 1) * 24) / columns, 0))
    expect(cards[0]!.getBoundingClientRect().width).toBeGreaterThanOrEqual(360)
    if (columns > 1) expect(across(cards[0]!, cards[1]!)).toBeCloseTo(24, 0)
    expect(down(cards[0]!, cards[columns]!)).toBeCloseTo(24, 0)
  },
}

export const Blocks: StoryObj = { name: 'Rows and carousels, spaced by their blocks', render: () => <Homes url="/spaced" /> }

export const BlocksChecks: StoryObj = {
  ...Blocks,
  name: 'Rows and carousels, spaced by their blocks (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = (name: string) => canvas.findByRole('region', { name })
    const row = async (name: string) => within(await region(name)).findByRole('list', { name: 'Homes' })

    // A row's own width and gap win over the display's
    const own = await cardsOf(await row('Own spacing'))
    expect(own[0]!.getBoundingClientRect().width).toBe(300)
    expect(across(own[0]!, own[1]!)).toBeCloseTo(8, 0)

    // Without its own, a row takes the display's
    const shared = await cardsOf(await row("The display's spacing"))
    expect(shared[0]!.getBoundingClientRect().width).toBe(360)
    expect(across(shared[0]!, shared[1]!)).toBeCloseTo(24, 0)

    // A carousel's quarter of the row, but no narrower than its own least width, 4px apart
    const carousel = await row('Carousel')
    const quarter = (carousel.getBoundingClientRect().width + 4) / 4 - 4
    const slides = await cardsOf(carousel)
    expect(slides[0]!.getBoundingClientRect().width).toBeCloseTo(Math.max(quarter, 280), 0)
    expect(across(slides[0]!, slides[1]!)).toBeCloseTo(4, 0)

    // Stacked cards 32px apart
    const stack = await cardsOf(await region('Stack'))
    expect(down(stack[0]!, stack[1]!)).toBeCloseTo(32, 0)
  },
}
