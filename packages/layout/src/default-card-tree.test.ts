import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { CardMeta, CardTitle } from './card-blocks'
import { cardText, cardTreeFields, cardTreeFindings, pruneCardTree } from './card-tree'
import { structureProblems } from './check-structure'
import { defaultCardTree } from './default-card-tree'
import { field, model } from './testing/models'

const models = {
  homes: model('homes', [
    field('id', 'integer', { readOnly: true }),
    field('address', 'text'),
    field('status', 'enum', { enumValues: ['listed', 'sold'] }),
    field('blurb', 'text'),
    field('price', 'integer'),
    field('rent', 'integer'),
    field('listed_on', 'date'),
    field('garden', 'boolean'),
    field('agent', 'text'),
    field('photo', 'file'),
  ]),
}
const input = { models, actions: () => new Set<string>() }

const types = (node: ReturnType<typeof defaultCardTree>): string[] => [node.type, ...node.children.flatMap((child) => (typeof child === 'string' ? [] : types(child)))]

describe('defaultCardTree', () => {
  const full = defaultCardTree({ image: 'photo', title: 'address', subtitle: 'blurb', amount: ['price', 'rent'], badge: 'status', code: 'agent', meta: ['listed_on'], footer: ['agent'], flags: ['garden'], dots: ['offers'], favorite: { resource: 'saved', field: 'home_id' } })

  it("draws each slot the display names with its card block, in the built-in card's order", () => {
    expect(types(full)).toEqual(['Column', 'CardPicture', 'CardTitle', 'CardFavorite', 'CardSubtitle', 'CardAmount', 'CardCode', 'CardMeta', 'CardFlags', 'CardFooter', 'CardDots'])
    expect(types(defaultCardTree({ title: 'address' }))).toEqual(['Column', 'CardTitle'])
    expect(full.children[1]).toMatchObject({ type: 'CardTitle', props: { source: 'address', badge: 'status' } })
  })

  it('sends the footer to the foot of a card without meta fields', () => {
    const footer = (tree: ReturnType<typeof defaultCardTree>) => tree.children.find((child) => typeof child !== 'string' && child.type === 'CardFooter')
    expect(footer(defaultCardTree({ title: 'address', footer: ['agent'] }))).toMatchObject({ props: { sources: ['agent'], className: 'mt-auto' } })
    expect(footer(full)).toMatchObject({ props: { sources: ['agent'] } })
    expect((footer(full) as { props: Record<string, unknown> }).props.className).toBeUndefined()
  })

  it('is a card tree the server takes, reading the fields of the slots', () => {
    expect(cardTreeFindings(full, 'homes', input)).toEqual({ problems: [], warnings: [] })
    expect(cardTreeFields(full, models.homes)).toEqual(['address', 'status', 'blurb', 'price', 'rent', 'agent', 'listed_on', 'garden'])
  })
})

describe('card blocks', () => {
  it('draw only in a card, and name fields the record has', () => {
    expect(structureProblems(Page({ title: 'Homes', children: CardTitle({ source: 'address' }) }))).toContain(`<Page> › <CardTitle source="address">: <CardTitle> draws only in a card's tree: d.cards(fields, { card: <tree> })`)
    expect(cardTreeFindings(CardMeta({ sources: ['listed_on', 'listd'] }), 'homes', input).problems).toEqual([expect.stringContaining('"listd" is no field of homes')])
  })

  it("keep the fields of several a caller can read, and go when they can read none", () => {
    const access = (hidden: string[]) => ({ models: { homes: { ...models.homes, fields: Object.fromEntries(Object.entries(models.homes.fields).filter(([name]) => !hidden.includes(name))) } }, permissions: {}, actions: input.actions })
    expect(pruneCardTree(CardMeta({ sources: ['listed_on', 'agent'] }), 'homes', access(['agent']))?.props.sources).toEqual(['listed_on'])
    expect(pruneCardTree(CardMeta({ sources: ['agent'] }), 'homes', access(['agent']))).toBeUndefined()
    expect(pruneCardTree(CardTitle({ source: 'agent' }), 'homes', access(['agent']))).toBeUndefined()
    expect(pruneCardTree(CardTitle({ source: 'address', badge: 'agent' }), 'homes', access(['agent']))?.props).toEqual({ source: 'address' })
  })

  it("read as the card's values in text", () => {
    const tree = defaultCardTree({ title: 'address', badge: 'status', amount: ['price', 'rent'], code: 'agent', meta: ['listed_on'], flags: ['garden'], footer: ['blurb', 'agent'] })
    const record = { address: '1 Canal St', status: 'listed', price: null, rent: 1450, agent: 'Ann', listed_on: '2026-12-01', garden: true, blurb: 'Bright' }
    const options = { fields: { status: { valueLabels: { listed: 'Listed' } }, listed_on: { label: 'Listed on' }, garden: { label: 'Garden' } } }
    expect(cardText(tree, record, options)).toBe('**1 Canal St**\n\nListed\n\n1450\n\n```\nAnn\n```\n\n**Listed on**: 2026-12-01\n\nGarden\n\nBright • Ann')
  })
})
