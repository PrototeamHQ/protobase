import { describe, expect, it } from 'vitest'
import type { LayoutItemModel } from '@protobase/schema'
import { defaultListPage } from '../default-list-page'
import { defaultRecordPage } from '../default-record-page'
import { renderText } from './render-text'
import type { ListScreenText, RecordScreenText } from './screen-text'

const columns = [{ name: 'title', label: 'Title' }, { name: 'state', label: 'State', valueLabels: { open: 'Open' } }]

describe("a list page's text", () => {
  const list: ListScreenText = { title: 'Tickets', help: 'Everything that broke', filters: [{ label: 'State', value: 'Open' }], search: 'lift', table: { columns, rows: [{ title: 'Broken lift', state: 'open' }] }, total: 3 }

  it('reads as its title, its filters, its first records and how many there are', () => {
    expect(renderText(defaultListPage(), { screen: { list } })).toBe(
      ['# Tickets', 'Everything that broke', '**State**: Open\n**Search**: lift', '| Title | State |\n| --- | --- |\n| Broken lift | Open |', 'The first 1 of 3.'].join('\n\n'),
    )
  })

  it('reads as nothing without the list', () => {
    expect(renderText(defaultListPage(), {})).toBe('')
  })
})

describe("a record page's text", () => {
  const items: LayoutItemModel[] = [
    { kind: 'section', title: 'Issue', fields: ['title', 'state'] },
    { kind: 'tab', title: 'Work', items: [{ kind: 'related', title: 'Claims', resource: 'claims', field: 'ticket_id' }] },
    { kind: 'sidebar', fields: ['state'] },
    { kind: 'history', title: 'History' },
  ]
  const record: RecordScreenText = {
    title: 'Broken lift',
    items,
    related: () => ({ columns: [{ name: 'who', label: 'Who' }], rows: [{ who: 'Sam' }] }),
    history: ['Pip set State to Open'],
    actions: ['Edit', 'Delete'],
    timestamps: [{ label: 'Created', value: '2026-12-19' }],
  }

  it('reads as its title, its items under their headings, its actions, Summary and timestamps', () => {
    const text = renderText(defaultRecordPage(), { screen: { record }, record: { title: 'Broken lift', state: 'open' }, fields: { title: { label: 'Title' }, state: { label: 'State', valueLabels: { open: 'Open' } } } })
    expect(text).toBe(
      [
        '# Broken lift',
        '## Issue',
        '**Title**: Broken lift\n**State**: Open',
        '## Work',
        '### Claims',
        '| Who |\n| --- |\n| Sam |',
        '## History',
        '- Pip set State to Open',
        '**Actions**: Edit, Delete',
        '## Summary',
        '**State**: Open',
        '**Created**: 2026-12-19',
      ].join('\n\n'),
    )
  })
})
