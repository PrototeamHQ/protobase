import { describe, expect, it } from 'vitest'
import { f } from './fields'
import { layout as l } from './layout'
import type { BlockElementModel } from './model'
import { ref } from './refs'
import { resource } from './resource'
import { view } from './view'

const tickets = resource('tickets').table('tickets').fields({ id: f.integer().readOnly(), title: f.text(), state: f.enum(['open', 'done']), notes: f.text() }).primaryKey((r) => r.id)

const el = (type: string, props: BlockElementModel['props'] = {}, children: BlockElementModel['children'] = []): BlockElementModel => ({ type, props, children })

describe('view.recordPage', () => {
  it("takes the RecordMain's items out as the view's layout, built as l.* builds them", () => {
    const tree = el('RecordPage', {}, [
      el('RecordTitle'),
      el('RecordColumns', {}, [
        el('RecordSidebar', {}, [el('RecordSummary'), el('RecordActions')]),
        el('RecordMain', {}, [
          el('RecordTabs', {}, [el('RecordTab', { title: 'Issue' }, [el('RecordSection', { title: 'Issue', fields: ['title', 'state'] })]), el('RecordTab', { title: 'Notes' }, [el('RecordSection', { title: 'Notes', fields: ['notes'] })])]),
          el('SidebarFields', { fields: ['state'] }),
          el('History', { limit: 5 }),
        ]),
      ]),
    ])
    const model = view<typeof tickets>('tickets').recordPage(tree).toModel(tickets.toModel())
    expect(model.layout).toEqual([
      l.tab('Issue', [l.section('Issue', [ref('title'), ref('state')])]),
      l.tab('Notes', [l.section('Notes', [ref('notes')])]),
      l.sidebar([ref('state')]),
      l.history(undefined, { limit: 5 }),
    ])
    expect(model.recordPage).toEqual(el('RecordPage', {}, [el('RecordTitle'), el('RecordColumns', {}, [el('RecordSidebar', {}, [el('RecordSummary'), el('RecordActions')]), el('RecordMain')])]))
  })

  it('keeps .layout(...) where the RecordMain is empty', () => {
    const model = view<typeof tickets>('tickets').layout((r) => [l.section('Issue', [r.title])]).recordPage(el('RecordPage', {}, [el('RecordMain')])).toModel(tickets.toModel())
    expect(model.layout).toEqual([l.section('Issue', [ref('title')])])
  })

  it('refuses items in both places, an item outside the RecordMain and a block the RecordMain does not hold', () => {
    const main = (...children: BlockElementModel[]) => el('RecordPage', {}, [el('RecordMain', {}, children)])
    expect(() => view<typeof tickets>('tickets').layout((r) => [l.section('Issue', [r.title])]).recordPage(main(el('History'))).toModel()).toThrow('go either in .layout(...) or in recordPage')
    expect(() => view<typeof tickets>('tickets').recordPage(el('RecordPage', {}, [el('History')])).toModel()).toThrow('View "tickets" recordPage › <RecordPage> › <History>: <History> is one of the record\'s items, which sit in the RecordMain')
    expect(() => view<typeof tickets>('tickets').recordPage(main(el('RecordTitle'))).toModel()).toThrow('a RecordMain holds the record\'s items, such as RecordSection, Related and RecordTabs, not <RecordTitle>')
    expect(() => view<typeof tickets>('tickets').recordPage(main(el('RecordTab', { title: 'A' }))).toModel()).toThrow('a RecordTab sits in a RecordTabs')
    // Its tabs are checked as the layout's are
    const tab = () => el('RecordTab', { title: 'Details' }, [el('RecordSection', { title: 'x', fields: ['title'] })])
    expect(() => view<typeof tickets>('tickets').recordPage(main(el('RecordTabs', {}, [tab(), tab()]))).toModel()).toThrow('two tabs are titled "Details"')
  })
})
