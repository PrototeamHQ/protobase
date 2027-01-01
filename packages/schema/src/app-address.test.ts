import { describe, expect, it } from 'vitest'
import { appPath, readAppPath } from './app-address'
import type { AppAddress } from './model'

const pages = new Set(['overview'])

describe('appPath', () => {
  it('writes lists, records, create forms and pages below the base path', () => {
    expect(appPath({ kind: 'list', resource: 'repairs' })).toBe('/repairs')
    expect(appPath({ kind: 'record', resource: 'repairs', key: 42 }, '/admin')).toBe('/admin/repairs/42')
    expect(appPath({ kind: 'create', resource: 'repairs' })).toBe('/repairs/new')
    expect(appPath({ kind: 'page', page: 'overview' }, '/admin')).toBe('/admin/overview')
    expect(appPath({ kind: 'form', form: 'contact' }, '/admin')).toBe('/admin/-/forms/contact')
    expect(appPath({ kind: 'home' })).toBe('/')
    expect(appPath({ kind: 'home' }, '/admin')).toBe('/admin/')
    expect(appPath({ kind: 'page', page: 'overview', tab: 'this-week' }, '/admin')).toBe('/admin/overview/this-week')
    expect(appPath({ kind: 'page', page: 'overview', params: { window: '30d', empty: '' } }, '/admin')).toBe('/admin/overview?window=30d')
  })

  it("writes a record's form as edit=true, and the record alone without it", () => {
    expect(appPath({ kind: 'record', resource: 'listings', key: 42, edit: true }, '/admin')).toBe('/admin/listings/42?edit=true')
    expect(appPath({ kind: 'record', resource: 'listings', key: 42, edit: false })).toBe('/listings/42')
  })

  it('writes a list state in one order, leaving out what is empty', () => {
    expect(appPath({ kind: 'list', resource: 'repairs', filterLayout: 'panel', orderBy: 'bookedOn desc', filter: 'status = "ready"', display: 'cards' })).toBe(
      '/repairs?display=cards&filter=status+%3D+%22ready%22&order_by=bookedOn+desc&layout=panel',
    )
    expect(appPath({ kind: 'list', resource: 'repairs', display: undefined })).toBe('/repairs')
    expect(appPath({ kind: 'list', resource: 'changelog', list: 'updates', filter: 'x = 1' })).toBe('/changelog?list=updates&filter=x+%3D+1')
    const named = { kind: 'list', resource: 'changelog', list: 'updates', filter: 'x = 1' } as const
    expect(readAppPath(appPath(named), new Set())).toEqual(named)
    expect(appPath({ kind: 'list', resource: 'repairs', filter: '' })).toBe('/repairs?filter=')
  })

  it("writes where a list's map looks as its centre and zoom, to about a metre", () => {
    expect(appPath({ kind: 'list', resource: 'listings', display: 'map', map: { latitude: 52.370216, longitude: 4.895168, zoom: 12.456 } })).toBe('/listings?display=map&map=52.37022%2C4.89517%2C12.46')
  })

  it("writes the month or week a list's calendar shows as its scale and day", () => {
    expect(appPath({ kind: 'list', resource: 'repairs', display: 'calendar', calendar: { scale: 'month', day: '2026-10-01' } })).toBe('/repairs?display=calendar&calendar=month%2C2026-10-01')
  })

  it('writes the saved search a list was opened from last', () => {
    expect(appPath({ kind: 'list', resource: 'listings', filter: 'garden = true', savedSearch: '12' })).toBe('/listings?filter=garden+%3D+true&saved_search=12')
  })

  it("writes a create form's values as its query, leaving out empty ones", () => {
    expect(appPath({ kind: 'create', resource: 'notes', values: { listing_id: '42', body: 'Big garden', title: '' } })).toBe('/notes/new?listing_id=42&body=Big+garden')
  })

  it("writes a create page's step as a segment after new, apart from its values", () => {
    expect(appPath({ kind: 'create', resource: 'machines', step: 'network', values: { step: 'not the step' } })).toBe('/machines/new/network?step=not+the+step')
  })

  it('keeps a key with a slash or comma in one segment, and joins composite keys', () => {
    expect(appPath({ kind: 'record', resource: 'files', key: 'a/b' })).toBe('/files/a%2Fb')
    expect(appPath({ kind: 'record', resource: 'leaseTenants', key: [3, 7] })).toBe('/leaseTenants/3%2C7')
    expect(appPath({ kind: 'record', resource: 'lines', key: ['a,b', 2] })).toBe('/lines/a%252Cb%2C2')
  })
})

describe('readAppPath', () => {
  it('reads back what appPath writes', () => {
    const addresses: AppAddress[] = [
      { kind: 'list', resource: 'repairs' },
      { kind: 'list', resource: 'repairs', display: 'board', filter: 'status = "ready" AND bike : "e"', orderBy: 'bookedOn desc', filterLayout: 'panel' },
      { kind: 'list', resource: 'listings', display: 'map', map: { latitude: -33.87, longitude: 151.21, zoom: 9.5 } },
      { kind: 'list', resource: 'listings', filter: 'garden = true', savedSearch: '3,7' },
      { kind: 'list', resource: 'repairs', display: 'calendar', calendar: { scale: 'month', day: '2026-10-01' } },
      { kind: 'list', resource: 'repairs', calendar: { scale: 'week', day: '2026-10-12' } },
      { kind: 'list', resource: 'repairs', display: 'timeline', timeline: { scale: 'quarter', day: '2026-10-01' } },
      { kind: 'record', resource: 'files', key: 'a/b' },
      { kind: 'record', resource: 'leaseTenants', key: '3,7' },
      { kind: 'record', resource: 'listings', key: '42', edit: true },
      { kind: 'create', resource: 'repairs' },
      { kind: 'create', resource: 'notes', values: { listing_id: '42', body: 'Big garden & a shed' } },
      { kind: 'create', resource: 'machines', step: 'network', values: { name: 'web1' } },
      { kind: 'page', page: 'overview' },
      { kind: 'page', page: 'overview', tab: 'this-week' },
      { kind: 'page', page: 'overview', params: { window: '30d', task: 'a&b' } },
      { kind: 'page', page: 'overview', tab: 'this-week', params: { window: '7d' } },
    ]
    for (const address of addresses) expect(readAppPath(appPath(address), pages)).toEqual(address)
  })

  it('reads a third segment only after new, and not on a page', () => {
    expect(readAppPath('/machines/new/network', pages)).toEqual({ kind: 'create', resource: 'machines', step: 'network' })
    expect(readAppPath('/machines/42/network', pages)).toBeUndefined()
    expect(readAppPath('/overview/new/network', pages)).toBeUndefined()
    expect(readAppPath('/machines/new/network/more', pages)).toBeUndefined()
  })

  it('round trips the open groups by title, with and without the form', () => {
    for (const open of [['More'], ['Fine print', 'A & B, C']]) {
      for (const edit of [false, true]) {
        const address: AppAddress = { kind: 'record', resource: 'listings', key: '42', ...(edit && { edit }), open }
        expect(readAppPath(appPath(address), pages)).toEqual(address)
      }
    }
    expect(appPath({ kind: 'record', resource: 'listings', key: 42, edit: true, open: ['More'] })).toBe('/listings/42?edit=true&open=More')
    expect(appPath({ kind: 'record', resource: 'listings', key: 42, open: [] })).toBe('/listings/42')
  })

  it('round trips the shown tab, alone and with the form and open groups, and reads an empty one as none', () => {
    const address: AppAddress = { kind: 'record', resource: 'listings', key: '42', tab: 'Money' }
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    expect(appPath({ ...address, edit: true, open: ['More'] })).toBe('/listings/42?edit=true&open=More&tab=Money')
    expect(readAppPath('/listings/42?edit=true&open=More&tab=Money', pages)).toEqual({ ...address, edit: true, open: ['More'] })
    expect(readAppPath('/listings/42?tab=', pages)).toEqual({ kind: 'record', resource: 'listings', key: '42' })
  })

  it('ignores empty and repeated open groups', () => {
    expect(readAppPath('/listings/42?open=&open=More&open=More', pages)).toEqual({ kind: 'record', resource: 'listings', key: '42', open: ['More'] })
  })

  it("writes a record's standard page as standard=true, after the form's words, and reads only true as it", () => {
    const address: AppAddress = { kind: 'record', resource: 'listings', key: '42', edit: true, tab: 'Money', standard: true }
    expect(appPath(address)).toBe('/listings/42?edit=true&tab=Money&standard=true')
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    expect(appPath({ kind: 'record', resource: 'listings', key: 42, standard: false })).toBe('/listings/42')
    expect(readAppPath('/listings/42?standard=1', pages)).toEqual({ kind: 'record', resource: 'listings', key: '42' })
  })

  it("writes a record page that joins the record's call as call=join, and reads only join as it", () => {
    const address: AppAddress = { kind: 'record', resource: 'conversations', key: '7', call: 'join' }
    expect(appPath(address)).toBe('/conversations/7?call=join')
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    expect(readAppPath('/conversations/7?call=start', pages)).toEqual({ kind: 'record', resource: 'conversations', key: '7' })
  })

  it('writes the change a link opens as change=<transaction>, and reads only a transaction number as one', () => {
    const address: AppAddress = { kind: 'record', resource: 'repairs', key: '7', change: '23050' }
    expect(appPath(address)).toBe('/repairs/7?change=23050')
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    for (const change of ['0', '-1', '1.5', 'last', '', '9999999999999999999']) expect(readAppPath(`/repairs/7?change=${change}`, pages)).toEqual({ kind: 'record', resource: 'repairs', key: '7' })
  })

  it("writes a workflow's version and run as version=<number> and run=<key>, and reads only a version from 1 as one", () => {
    const address: AppAddress = { kind: 'record', resource: 'workflows', key: 'w-1', version: 3, run: 'r 7' }
    expect(appPath(address)).toBe('/workflows/w-1?version=3&run=r+7')
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    for (const version of ['0', '-1', '2.5', 'two', ''])
      expect(readAppPath(`/workflows/w-1?version=${version}&run=`, pages)).toEqual({ kind: 'record', resource: 'workflows', key: 'w-1' })
  })

  it("writes a record's file opened in its viewer as file=<field>, and reads an empty one as none", () => {
    const address: AppAddress = { kind: 'record', resource: 'attachments', key: '7', file: 'file' }
    expect(appPath(address)).toBe('/attachments/7?file=file')
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    expect(readAppPath('/attachments/7?file=', pages)).toEqual({ kind: 'record', resource: 'attachments', key: '7' })
  })

  it("writes a record's document opened in its viewer as document=<name>, and reads an empty one as none", () => {
    const address: AppAddress = { kind: 'record', resource: 'invoices', key: '7', document: 'pdf' }
    expect(appPath(address)).toBe('/invoices/7?document=pdf')
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    expect(readAppPath('/invoices/7?document=', pages)).toEqual({ kind: 'record', resource: 'invoices', key: '7' })
  })

  it('writes the related record a focus page shows as item=<key>, beside its panel', () => {
    const address: AppAddress = { kind: 'record', resource: 'gos', key: '4', panel: 'details', item: '17' }
    expect(appPath(address)).toBe('/gos/4?panel=details&item=17')
    expect(readAppPath('/gos/4?panel=details&item=17', pages)).toEqual(address)
    expect(readAppPath('/gos/4?item=', pages)).toEqual({ kind: 'record', resource: 'gos', key: '4' })
  })

  it("writes a conversation's open thread as thread=<key>, and reads an empty one as none", () => {
    const address: AppAddress = { kind: 'record', resource: 'channels', key: '1', thread: '12' }
    expect(appPath(address)).toBe('/channels/1?thread=12')
    expect(readAppPath(appPath(address), pages)).toEqual(address)
    expect(readAppPath('/channels/1?thread=', pages)).toEqual({ kind: 'record', resource: 'channels', key: '1' })
  })

  it('reads only edit=true as the form', () => {
    expect(readAppPath('/listings/42?edit=1', pages)).toEqual({ kind: 'record', resource: 'listings', key: '42' })
    expect(readAppPath('/listings/42?edit=false', pages)).toEqual({ kind: 'record', resource: 'listings', key: '42' })
  })

  it('gives a composite key in the text form the record API takes', () => {
    expect(readAppPath(appPath({ kind: 'record', resource: 'lines', key: ['a,b', 2] }), pages)).toEqual({ kind: 'record', resource: 'lines', key: 'a%2Cb,2' })
  })

  it('ignores parameters it does not know and a filter layout it cannot use', () => {
    expect(readAppPath('/repairs?layout=grid&page=2', pages)).toEqual({ kind: 'list', resource: 'repairs' })
  })

  it('ignores a map view it cannot read or that lies off the map', () => {
    for (const map of ['52,4', '52,4,9,1', 'a,4,9', '52,,9', '91,4,9', '52,181,9', '52,4,23', '52,4,-1']) {
      expect(readAppPath(`/listings?map=${map}`, pages)).toEqual({ kind: 'list', resource: 'listings' })
    }
  })

  it("writes the period a list's timeline shows as its scale and day", () => {
    expect(appPath({ kind: 'list', resource: 'repairs', display: 'timeline', timeline: { scale: 'quarter', day: '2026-10-01' } })).toBe('/repairs?display=timeline&timeline=quarter%2C2026-10-01')
  })

  it('ignores a timeline period of a scale it does not have, and a calendar scale of the timeline', () => {
    expect(readAppPath('/repairs?timeline=day,2026-10-01', pages)).toEqual({ kind: 'list', resource: 'repairs' })
    expect(readAppPath('/repairs?calendar=quarter,2026-10-01', pages)).toEqual({ kind: 'list', resource: 'repairs' })
  })

  it('ignores a calendar view it cannot read or whose day does not exist', () => {
    for (const calendar of ['day,2026-10-01', 'month,2026-13-01', 'month,2026-02-30', 'month,2026-1-01', 'month', 'month,2026-10-01,x']) {
      expect(readAppPath(`/repairs?calendar=${calendar}`, pages)).toEqual({ kind: 'list', resource: 'repairs' })
    }
  })

  it("reads a page's tab from the segment after it", () => {
    expect(readAppPath('/overview/this-week', pages)).toEqual({ kind: 'page', page: 'overview', tab: 'this-week' })
  })

  it('reads nothing at the root, under /-/, below a tab, deeper than a record, or from broken encoding', () => {
    for (const path of ['/', '/-/account', '/-', '/overview/x/y', '/repairs/1/notes', '/repairs/%E0%A4%A']) expect(readAppPath(path, pages)).toBeUndefined()
  })

  it('puts the account page and its tabs under /-/, where the app draws it', () => {
    expect(appPath({ kind: 'page', page: 'account' })).toBe('/-/account')
    expect(appPath({ kind: 'page', page: 'account', tab: 'preferences' }, '/admin')).toBe('/admin/-/account/preferences')
  })
})
