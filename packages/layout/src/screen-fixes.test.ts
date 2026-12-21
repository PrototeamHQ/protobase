import { describe, expect, it } from 'vitest'
import { Show, Stat } from './blocks'
import { batchValues, pageBatches } from './card-batches'
import { CardTitle } from './card-blocks'
import { cardTreeFields, cardTreeFindings } from './card-tree'
import { Text } from './elements'
import { ListFilters, ListPage, ListSearch, ListTable } from './list-page-blocks'
import { ReferenceManyField } from './list-blocks'
import { RecordMain, RecordPage, Timestamps } from './record-page-blocks'
import { renderText } from './text/render-text'
import { field, model } from './testing/models'

const models = {
  tickets: model('tickets', [field('id', 'integer', { readOnly: true }), field('title', 'text'), field('state', 'text'), field('score', 'integer'), field('flag', 'boolean')]),
  notes: model('notes', [field('id', 'integer', { readOnly: true }), field('ticket_id', 'integer'), field('body', 'text')]),
}
const table = { columns: [], rows: [] }
const list = { title: 'Tickets', filters: [{ label: 'State', value: '*open*' }], search: 'printer', sort: 'Title', table }

describe('cards, their batches and the screens as text', () => {
  it("read a Stat's own field, and say a count filter that does not parse", () => {
    expect(cardTreeFields(Stat({ label: 'Score', field: 'score' }), models.tickets)).toContain('score')
    const input = { models, actions: () => new Set<string>() }
    expect(cardTreeFindings(Stat({ label: 'Notes', resource: 'notes', filter: 'ticket_id =' }), 'tickets', input).problems.join('\n')).toContain('is no valid filter')
    // The API's own functions pass, as the API reads the filter
    expect(cardTreeFindings(Stat({ label: 'Urgent', resource: 'notes', filter: 'ticket_id = {{id}} AND regex(body, "urgent")' }), 'tickets', input).problems).toEqual([])
    // A filter that writes a slot's stand-in itself cannot be told from its slots, so it is refused rather than misread
    expect(cardTreeFindings(Stat({ label: 'Odd', resource: 'notes', filter: 'body = "__pb_slot_0__" AND regex(body, "{{id}}")' }), 'tickets', input).problems).not.toEqual([])
  })

  it("batch a list in a Show's fallback, and tie a count by a boolean", () => {
    const tree = Show({ when: 'state = "open"', fallback: ReferenceManyField({ reference: 'notes', target: 'ticket_id', perPage: 3 }), children: Text({ children: 'x' }) })
    expect(pageBatches(tree, models).map((batch) => batch.block)).toEqual(['/props/fallback'])
    expect(batchValues({ kind: 'count', block: '', resource: 'notes', by: 'ticket_id', source: 'flag' }, [{ flag: false }, { flag: true }])).toEqual([false, true])
  })

  it('read a search placed by itself, escape plain values, keep a badge a badge, and read a blocks item', () => {
    const page = ListPage({ children: [ListSearch({}), ListFilters({}), ListTable({})] })
    const text = renderText(page, { screen: { list } })
    expect(text.match(/printer/g)).toHaveLength(1)
    expect(text).toContain('\\*open\\*')
    expect(renderText(CardTitle({ source: 'title', badge: 'state' }), { record: { title: '', state: 'Open' } })).not.toContain('**Open**')
    const record = { title: 'T-1', items: [{ kind: 'blocks' as const, tree: Text({ children: 'Visible' }) }], related: () => undefined, actions: [], timestamps: [{ label: 'Created', value: '*today*' }] }
    const shown = renderText(RecordPage({ children: [RecordMain({}), Timestamps({})] }), { screen: { record } })
    expect(shown).toContain('Visible')
    expect(shown).toContain('\\*today\\*')
  })
})
