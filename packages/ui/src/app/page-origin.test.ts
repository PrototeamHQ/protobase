import { describe, expect, it } from 'vitest'
import { originOf, trailTo } from './page-origin'

const today = { url: '/admin/today?day=monday', trail: ['Work', { label: 'Today', href: '/admin/today' }], origin: undefined }
const fromToday = ['Work', { label: 'Today', href: '/admin/today?day=monday' }]

describe('originOf', () => {
  it('leads back to the page a link was followed on, at the address it had', () => {
    expect(originOf('/admin/jobs/7', false, today)).toEqual(fromToday)
  })

  it('keeps the origin when the entry is replaced or shows another address of the same page', () => {
    const job = { url: '/admin/jobs/7', trail: [{ label: 'Jobs', href: '/admin/jobs' }, { label: 'Leak', href: '/admin/jobs/7' }], origin: fromToday }
    expect(originOf('/admin/jobs/7?edit=true', false, job)).toEqual(fromToday)
    expect(originOf('/admin/jobs/8', true, job)).toEqual(fromToday)
  })

  it('passes on the origin of a page without a trail, such as the create form', () => {
    expect(originOf('/admin/jobs/8', false, { url: '/admin/jobs/new', trail: undefined, origin: fromToday })).toEqual(fromToday)
  })

  it('cuts the trail at a page it already passes, which keeps where it was first opened from', () => {
    const list = { url: '/jobs?filter=open', trail: ['Work', { label: 'Jobs', href: '/jobs' }], origin: undefined }
    const job = { basePath: '', address: { kind: 'record', resource: 'jobs', key: '7' }, resourceLabel: 'Jobs', recordTitle: 'Leak' } as const
    const client = { basePath: '', address: { kind: 'record', resource: 'clients', key: '1' }, resourceLabel: 'Clients', recordTitle: 'Ada' } as const
    const fromList = ['Work', { label: 'Jobs', href: '/jobs?filter=open' }]
    const first = originOf('/jobs/7', false, list)
    expect(first).toEqual(fromList)
    const second = originOf('/clients/1', false, { url: '/jobs/7', trail: trailTo({ ...job, origin: first }), origin: first })
    expect(second).toEqual([...fromList, { label: 'Leak', href: '/jobs/7' }])
    expect(originOf('/jobs/7', false, { url: '/clients/1', trail: trailTo({ ...client, origin: second }), origin: second })).toEqual(fromList)
  })

  it('keeps the nearest five crumbs', () => {
    const crumbs = Array.from({ length: 7 }, (_, index) => ({ label: `${index}`, href: `/jobs/${index}` }))
    expect(originOf('/jobs/9', false, { url: '/jobs/6', trail: crumbs, origin: undefined })).toEqual(crumbs.slice(2))
  })

  it('never makes a page its own origin', () => {
    expect(originOf('/admin/today', false, { url: '/admin/jobs/new', trail: undefined, origin: fromToday })).toBeUndefined()
  })

  it('has none for a page opened from one that has none to pass on', () => {
    expect(originOf('/admin/jobs/7', false, { url: '/admin', trail: undefined, origin: undefined })).toBeUndefined()
  })
})

describe('trailTo', () => {
  it('names a record, whose own trail leaves that to its heading', () => {
    expect(trailTo({ basePath: '', address: { kind: 'record', resource: 'jobs', key: '7' }, resourceLabel: 'Jobs', recordTitle: 'Leak' })).toEqual([{ label: 'Jobs', href: '/jobs' }, { label: 'Leak', href: '/jobs/7' }])
  })

  it('names a record still loading by its key', () => {
    expect(trailTo({ basePath: '', address: { kind: 'record', resource: 'jobs', key: '7' }, resourceLabel: 'Jobs', recordLoading: true })?.at(-1)).toEqual({ label: '7', href: '/jobs/7' })
  })

  it('names an account page', () => {
    expect(trailTo({ basePath: '', address: undefined, accountPage: 'Members' })).toEqual([{ label: 'Members' }])
  })

  it('has none for the create form, the root or a page the app does not have', () => {
    expect(trailTo({ basePath: '', address: { kind: 'create', resource: 'jobs' }, resourceLabel: 'Jobs' })).toBeUndefined()
    expect(trailTo({ basePath: '', address: undefined })).toBeUndefined()
    expect(trailTo({ basePath: '', address: { kind: 'page', page: 'gone' } })).toBeUndefined()
  })
})
