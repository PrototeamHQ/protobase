import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { f, resource, view, type FieldModel, type ListDisplayModel } from '@protobase/schema'
import { amountParts, defaultDisplay, displayChoices, displayRow, filledAmount, filledCode, filledMeta, listDefaultDisplay, listDisplayChoices, loadedFields, mapCards, phoneRows, rawCode, shownDisplay, shownFields, shownListDisplay, sortFields } from './list-displays'
import { CodeBlock } from '../../primitives/code-block'
import { Action, Column, Field, Show, Text } from '@protobase/layout'

const repairs = resource('repairs')
  .table('repairs')
  .fields({ id: f.integer(), number: f.text().sortable(), customerId: f.relation('customers'), status: f.enum(['booked', 'ready']), bookedOn: f.date().sortable() })
  .primaryKey((r) => r.id)
const model = repairs.toModel()
const Board = Object.assign((props: { by: string }) => props, { blockName: 'Board', custom: true })
const boardView = view<typeof repairs>('repairs')
  .title((r) => r.number)
  .list((r, d) => ({
    columns: [r.number, r.status],
    displays: [d.cards({ subtitle: r.customerId, badge: r.status, meta: [r.bookedOn] }), d.custom(Board, { name: 'board', label: 'Workshop board', icon: 'kanban', fields: [r.number, r.customerId], props: { by: r.status } })],
    default: 'board',
  }))
  .toModel()

describe('shownDisplay', () => {
  it('shows the table for its name, a display for its, and the default for a name the view does not have', () => {
    expect(shownDisplay(boardView, 'table')).toBeUndefined()
    expect(shownDisplay(boardView, 'cards')).toMatchObject({ kind: 'cards' })
    expect(shownDisplay(boardView, 'calendar')).toMatchObject({ name: 'board' })
    expect(shownDisplay(view<typeof repairs>('repairs').toModel(), 'calendar')).toBeUndefined()
  })
})

describe('defaultDisplay', () => {
  it('opens the default, or the table, from the sm breakpoint up', () => {
    expect(defaultDisplay(boardView, false)).toBe('board')
    expect(defaultDisplay(undefined, false)).toBe('table')
  })

  it('opens the default on any screen, the board included', () => {
    expect(defaultDisplay(boardView, true)).toBe('board')
    const tableDefault = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.cards({})], default: 'table' }))
      .toModel()
    expect(defaultDisplay(tableDefault, true)).toBe('table')
  })

  it('opens the first cards display below sm when nothing is set, never a custom display', () => {
    const cardsUnset = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.cards({}), d.cards({ meta: [r.bookedOn] }, { name: 'compact' })] }))
      .toModel()
    expect(defaultDisplay(cardsUnset, true)).toBe('cards')
    expect(defaultDisplay(cardsUnset, false)).toBe('table')
    const twoCards = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.cards({}), d.cards({ meta: [r.bookedOn] }, { name: 'compact' })], default: 'compact' }))
      .toModel()
    expect(defaultDisplay(twoCards, true)).toBe('compact')
    const customOnly = view<typeof repairs>('repairs')
      .list((r, d) => ({ columns: [r.number], displays: [d.custom(Board, { name: 'board', label: 'Board', fields: [r.number], props: { by: r.status } })] }))
      .toModel()
    expect(defaultDisplay(customOnly, true)).toBe('table')
    expect(defaultDisplay(undefined, true)).toBe('table')
  })

  it('opens the display the caller prefers instead of the default, the table too below sm', () => {
    expect(defaultDisplay(boardView, false, 'table')).toBe('table')
    expect(defaultDisplay(boardView, true, 'table')).toBe('table')
    expect(defaultDisplay(undefined, false, 'table')).toBe('table')
  })
})

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().sortable(), title: f.text().sortable(), blocked: f.boolean(), state: f.enum(['open', 'done']), kind: f.text().sortable(), ownerId: f.relation('users'), dueOn: f.date() })
  .primaryKey((r) => r.id)
const tasksModel = tasks.toModel()
const tableOnly = view<typeof tasks>('tasks')
  .title((r) => r.title)
  .list((r) => ({ columns: [r.id, r.blocked, r.state, r.kind, r.ownerId, r.dueOn] }))
  .toModel()

describe('phoneRows', () => {
  it('shows the title, the first enum as a badge and the next two columns that are not booleans', () => {
    expect(phoneRows(tasksModel, tableOnly)).toEqual({ kind: 'cards', name: 'rows', label: 'List', icon: 'list', title: 'title', badge: 'state', footer: ['id', 'kind'] })
  })

  it('leaves the badge out for a list without an enum column', () => {
    const plain = view<typeof tasks>('tasks').list((r) => ({ columns: [r.title, r.kind] })).toModel()
    expect(phoneRows(tasksModel, plain)).toEqual({ kind: 'cards', name: 'rows', label: 'List', icon: 'list', title: 'title', footer: ['kind'] })
  })

  it('is not there for a view with a cards display', () => {
    expect(phoneRows(model, boardView)).toBeUndefined()
  })
})

describe('listDefaultDisplay and shownListDisplay', () => {
  it("opens a table-only list in the phone's rows below sm, and in the table from sm up", () => {
    expect(listDefaultDisplay(tasksModel, tableOnly, true)).toBe('rows')
    expect(listDefaultDisplay(tasksModel, tableOnly, false)).toBe('table')
  })

  it('keeps the default below sm, the table included, in place of cards or rows', () => {
    expect(listDefaultDisplay(model, boardView, true)).toBe('board')
    const tableDefault = view<typeof tasks>('tasks').list((r) => ({ columns: [r.title, r.state], default: 'table' })).toModel()
    expect(listDefaultDisplay(tasksModel, tableDefault, true)).toBe('table')
    const mapped = resource('tasks').table('tasks').fields({ id: f.integer(), title: f.text(), lat: f.decimal({ precision: 8, scale: 6 }).filterable(), lng: f.decimal({ precision: 9, scale: 6 }).filterable() }).primaryKey((r) => r.id)
    const mapView = view<typeof mapped>('tasks').list((r, d) => ({ columns: [r.title], displays: [d.map({ latitude: r.lat, longitude: r.lng })], default: 'map' })).toModel(mapped.toModel())
    expect(listDefaultDisplay(mapped.toModel(), mapView, true)).toBe('map')
  })

  it("shows the phone's rows when the address names them, on any screen", () => {
    expect(shownListDisplay(tasksModel, tableOnly, 'rows')).toMatchObject({ kind: 'cards', name: 'rows' })
    expect(shownListDisplay(tasksModel, tableOnly, 'table')).toBeUndefined()
    expect(shownListDisplay(model, boardView, 'cards')).toMatchObject({ kind: 'cards', name: 'cards' })
  })

  it('offers the List next to the table below sm only', () => {
    expect(listDisplayChoices(tasksModel, tableOnly, true).map((choice) => choice.name)).toEqual(['table', 'rows'])
    expect(listDisplayChoices(tasksModel, tableOnly, false).map((choice) => choice.name)).toEqual(['table'])
    expect(listDisplayChoices(model, boardView, true)).toEqual(displayChoices(boardView))
  })

  it("loads the title with the table's columns, and sorts the rows by the table's sortable columns", () => {
    expect(loadedFields(tasksModel, tableOnly, ['id', 'state'])).toContain('title')
    expect(sortFields(tasksModel, tableOnly, phoneRows(tasksModel, tableOnly)!)).toEqual(['title', 'id', 'kind'])
  })
})

describe('displayChoices', () => {
  it('offers the table first, then each display by its label or name', () => {
    expect(displayChoices(boardView)).toEqual([
      { name: 'table', label: 'Table', icon: 'table' },
      { name: 'cards', label: 'Cards', icon: 'cards' },
      { name: 'board', label: 'Workshop board', icon: 'kanban' },
    ])
  })
})

describe('loadedFields and sortFields', () => {
  it('loads the fields of every display once, the cards title being the view title', () => {
    expect(loadedFields(model, boardView, ['number', 'status'])).toEqual(['number', 'status', 'customerId', 'bookedOn'])
  })

  it("loads a card's image with the rest of the card", () => {
    const pictured = resource('repairs').table('repairs').fields({ id: f.integer(), number: f.text(), photo: f.file().accept(['image/*']) }).primaryKey((r) => r.id)
    const cards = view<typeof pictured>('repairs').list((r, d) => ({ columns: [r.number], displays: [d.cards({ image: r.photo })] })).toModel(pictured.toModel())
    expect(loadedFields(pictured.toModel(), cards, ['number'])).toEqual(['number', 'photo'])
  })

  it("loads a card's code field with the rest of the card", () => {
    const runners = resource('runners').table('runners').fields({ id: f.integer(), name: f.text(), command: f.text() }).primaryKey((r) => r.id)
    const cards = view<typeof runners>('runners').list((r, d) => ({ columns: [r.name], displays: [d.cards({ title: r.name, code: r.command })] })).toModel(runners.toModel())
    expect(loadedFields(runners.toModel(), cards, ['name'])).toEqual(['name', 'command'])
  })

  it("loads what a card's tree reads with the rest of the list, on cards, a board and the card a map shows, the fields of its actions' conditions too", () => {
    const tickets = resource('tickets')
      .table('tickets')
      .fields({ id: f.integer(), title: f.text(), state: f.enum(['open', 'done']).filterable(), lat: f.decimal({ precision: 8, scale: 6 }).filterable(), lng: f.decimal({ precision: 9, scale: 6 }).filterable(), due: f.date(), notes: f.text(), closable: f.boolean() })
      .primaryKey((r) => r.id)
    const card = Column({ children: [Field({ source: 'notes', label: false }), Show({ when: 'NOT isNull(due)', children: Text({ children: 'Due {{due}}' }) }), Action({ name: 'close' })] })
    const cards = view<typeof tickets>('tickets')
      .list((r, d) => ({ columns: [r.title], displays: [d.cards({ title: r.title }, { card }), d.board({ by: r.state }, { card }), d.map({ latitude: r.lat, longitude: r.lng })] }))
      .actions((a) => [a.update('close', { label: 'Close', when: 'closable = true', set: { state: 'done' } })])
      .toModel(tickets.toModel())
    const [shown, board, map] = cards.list!.displays!
    expect(shownFields(tickets.toModel(), cards, shown!)).toEqual(['title', 'notes', 'due', 'closable'])
    expect(shownFields(tickets.toModel(), cards, board!)).toEqual(['state', 'title', 'notes', 'due', 'closable'])
    expect(shownFields(tickets.toModel(), cards, map!)).toEqual(['lat', 'lng', 'title', 'notes', 'due', 'closable'])
  })

  it("loads the field a checklist action reads its boxes from, though no column shows it", () => {
    const steps = resource('steps').table('steps').fields({ id: f.integer(), title: f.text(), checklist: f.json() }).primaryKey((r) => r.id)
    const signed = view<typeof steps>('steps')
      .list((r) => ({ columns: [r.title] }))
      .actions((a) => [a.create('approve', { resource: 'notes', values: {}, label: 'Approve', bulk: true, inputs: (i) => [i.checklist('checked', { label: 'Checked', from: 'checklist' })] })])
      .toModel(steps.toModel())
    expect(loadedFields(steps.toModel(), signed, ['title'])).toEqual(['title', 'checklist'])
  })

  it("loads the fields a column's link text names", () => {
    const reports = resource('reports').table('reports').fields({ id: f.integer(), url: f.text(), title: f.text() }).primaryKey((r) => r.id)
    const linked = view<typeof reports>('reports').fields((r) => ({ url: r.url.format('url', { text: '{{title}}' }) })).list((r) => ({ columns: [r.url] })).toModel(reports.toModel())
    expect(loadedFields(reports.toModel(), linked, ['url'])).toEqual(['url', 'title'])
  })

  it('sorts a display by the sortable fields it shows', () => {
    expect(sortFields(model, boardView, shownDisplay(boardView, 'cards')!)).toEqual(['number', 'bookedOn'])
  })
})

describe('displayRow', () => {
  it('splits a loaded row into the record and the names of the records its relations point at', () => {
    expect(displayRow(model, { id: 7, number: 'R-7', customerId: { id: 3, name: 'Ada' }, status: 'ready' })).toEqual({
      key: '7',
      record: { id: 7, number: 'R-7', customerId: 3, status: 'ready' },
      labels: { customerId: 'Ada' },
    })
  })
})

describe('filledMeta', () => {
  it('keeps the meta fields with a value, false and zero included, in order', () => {
    const row = { key: '1', record: { purchase_price: null, rent_price: '1450.00', bedrooms: 0, garden: false, note: '' }, labels: {} }
    expect(filledMeta(row, ['purchase_price', 'rent_price', 'bedrooms', 'garden', 'note', 'missing'])).toEqual(['rent_price', 'bedrooms', 'garden'])
  })
})

describe('filledAmount', () => {
  it('takes the first amount field with a value', () => {
    expect(filledAmount({ key: '1', record: { purchase_price: null, rent_price: '1450.00' }, labels: {} }, ['purchase_price', 'rent_price'])).toBe('rent_price')
    expect(filledAmount({ key: '1', record: { purchase_price: '425000.00', rent_price: '1450.00' }, labels: {} }, ['purchase_price', 'rent_price'])).toBe('purchase_price')
    expect(filledAmount({ key: '1', record: { purchase_price: null }, labels: {} }, ['purchase_price'])).toBeUndefined()
  })
})

describe('filledCode', () => {
  it('takes the code field when it has a value, so an empty one shows no block', () => {
    expect(filledCode({ key: '1', record: { command: 'bun test --changed=main' }, labels: {} }, 'command')).toBe('command')
    expect(filledCode({ key: '1', record: { command: '' }, labels: {} }, 'command')).toBeUndefined()
    expect(filledCode({ key: '1', record: { command: null }, labels: {} }, 'command')).toBeUndefined()
    expect(filledCode({ key: '1', record: { command: 'ls' }, labels: {} }, undefined)).toBeUndefined()
  })
})

const field = (type: FieldModel['type']) => ({ name: 'x', column: 'x', type, nullable: false, readOnly: false, filterable: false, sortable: false, aliases: [] }) as FieldModel

describe('rawCode', () => {
  it('keeps a text value as stored, so its block shows its line breaks, leading spaces and markdown marks unchanged', () => {
    const script = 'set -e\n  bun install\n  **bun test**  --changed=main'
    expect(rawCode(field('text'), script)).toBe(script)
    expect(renderToStaticMarkup(createElement(CodeBlock, null, rawCode(field('text'), script)))).toContain(`>${script}</pre>`)
  })

  it('leaves another type to its display value', () => {
    expect(rawCode(field('integer'), 3)).toBeUndefined()
    expect(rawCode(field('enum'), 'ready')).toBeUndefined()
    expect(rawCode(undefined, 'ls')).toBeUndefined()
  })
})

describe('amountParts', () => {
  it('splits a number with its prefix from its suffix, and leaves anything else whole', () => {
    expect(amountParts(field('decimal'), '1450.00', { prefix: '€', suffix: ' /month', decimals: 0 })).toEqual({ amount: '€1,450', suffix: ' /month' })
    expect(amountParts(field('decimal'), '425000.00', { prefix: '€', decimals: 0 })).toEqual({ amount: '€425,000' })
    expect(amountParts(field('integer'), 120, { suffix: ' m²' })).toEqual({ amount: '120', suffix: ' m²' })
    expect(amountParts(field('text'), 'soon', { suffix: ' /month' })).toEqual({ amount: 'soon' })
  })
})

describe('mapCards', () => {
  const places = resource('places').table('places').fields({ id: f.integer(), name: f.text(), area: f.text(), lat: f.decimal({ precision: 8, scale: 6 }), lng: f.decimal({ precision: 9, scale: 6 }) }).primaryKey((r) => r.id)
  const placesModel = places.toModel()
  const mapped = (cards?: string) =>
    view<typeof places>('places')
      .title((r) => r.name)
      .list((r, d) => ({ columns: [r.name], displays: [d.cards({ subtitle: r.area }), d.cards({ meta: [r.area] }, { name: 'small' }), d.map({ latitude: r.lat, longitude: r.lng }, { ...(cards && { cards }) })] }))
      .toModel(placesModel)

  it("shows the card of the cards display it names, else the list's first, and loads the position with the card's fields", () => {
    const first = mapped()
    const map = shownDisplay(first, 'map') as Extract<ListDisplayModel, { kind: 'map' }>
    expect(mapCards(first, map)).toMatchObject({ name: 'cards', subtitle: 'area' })
    expect(shownFields(placesModel, first, map)).toEqual(['lat', 'lng', 'name', 'area'])
    const small = mapped('small')
    expect(mapCards(small, shownDisplay(small, 'map') as Extract<ListDisplayModel, { kind: 'map' }>)).toMatchObject({ name: 'small', meta: ['area'] })
    expect(displayChoices(first).at(-1)).toEqual({ name: 'map', label: 'Map', icon: 'map' })
  })

  it('shows the title alone without a cards display', () => {
    const alone = view<typeof places>('places').list((r, d) => ({ columns: [r.name], displays: [d.map({ latitude: r.lat, longitude: r.lng })] })).toModel(placesModel)
    expect(mapCards(alone, alone.list!.displays![0] as Extract<ListDisplayModel, { kind: 'map' }>)).toEqual({ kind: 'cards', name: 'map' })
  })
})
