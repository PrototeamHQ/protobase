import { describe, expect, it } from 'vitest'
import { breadcrumbFor } from './breadcrumb-for'
import { originFor, originOf, originReader, trailTo, type PageOrigin } from './page-origin'

const reader = 'user:sam'
const here = (trail: PageOrigin['trail'] | undefined) => ({ reader, trail })
const of = (trail: PageOrigin['trail']): PageOrigin => ({ reader, trail })

const today = { url: '/admin/today?day=monday', here: here(['Work', { label: 'Today', href: '/admin/today' }]), origin: undefined }
const fromToday = of(['Work', { label: 'Today', href: '/admin/today?day=monday' }])

describe('originOf', () => {
  it('leads back to the page a link was followed on, at the address it had', () => {
    expect(originOf('/admin/jobs/7', false, today)).toEqual(fromToday)
  })

  it('keeps the origin when the entry is replaced or shows another address of the same page', () => {
    const job = { url: '/admin/jobs/7', here: here([{ label: 'Jobs', href: '/admin/jobs' }, { label: 'Leak', href: '/admin/jobs/7' }]), origin: fromToday }
    expect(originOf('/admin/jobs/7?edit=true', false, job)).toEqual(fromToday)
    expect(originOf('/admin/jobs/8', true, job)).toEqual(fromToday)
  })

  it('passes on the origin of a page without a trail, such as the create form', () => {
    expect(originOf('/admin/jobs/8', false, { url: '/admin/jobs/new', here: here(undefined), origin: fromToday })).toEqual(fromToday)
  })

  it('cuts the trail at a page it already passes, which keeps where it was first opened from', () => {
    const list = { url: '/jobs?filter=open', here: here(['Work', { label: 'Jobs', href: '/jobs' }]), origin: undefined }
    const job = { basePath: '', address: { kind: 'record', resource: 'jobs', key: '7' }, resourceLabel: 'Jobs', recordTitle: 'Leak' } as const
    const client = { basePath: '', address: { kind: 'record', resource: 'clients', key: '1' }, resourceLabel: 'Clients', recordTitle: 'Ada' } as const
    const fromList = of(['Work', { label: 'Jobs', href: '/jobs?filter=open' }])
    const first = originOf('/jobs/7', false, list)
    expect(first).toEqual(fromList)
    const second = originOf('/clients/1', false, { url: '/jobs/7', here: here(trailTo({ ...job, origin: first?.trail })), origin: first })
    expect(second).toEqual(of([...fromList.trail, { label: 'Leak', href: '/jobs/7' }]))
    expect(originOf('/jobs/7', false, { url: '/clients/1', here: here(trailTo({ ...client, origin: second?.trail })), origin: second })).toEqual(fromList)
  })

  it('shows at most five crumbs, the nearest ones, with the record itself on a page without a heading', () => {
    const crumbs = Array.from({ length: 7 }, (_, index) => ({ label: `${index}`, href: `/jobs/${index}` }))
    expect(originOf('/jobs/9', false, { url: '/jobs/6', here: here(crumbs), origin: undefined })).toEqual(of(crumbs.slice(3)))
    const origin = originOf('/jobs/9', false, { url: '/jobs/6', here: here(crumbs), origin: undefined })!.trail
    const shown = breadcrumbFor({ basePath: '', address: { kind: 'record', resource: 'jobs', key: '9' }, resourceLabel: 'Jobs', recordTitle: 'Nine', headingless: true, origin })
    expect(shown).toHaveLength(5)
    expect(shown.at(-1)).toEqual({ label: 'Nine', href: '/jobs/9' })
  })

  it('never makes a page its own origin', () => {
    expect(originOf('/admin/today', false, { url: '/admin/jobs/new', here: here(undefined), origin: fromToday })).toBeUndefined()
  })

  it('has none for a page opened from one that has none to pass on', () => {
    expect(originOf('/admin/jobs/7', false, { url: '/admin', here: here(undefined), origin: undefined })).toBeUndefined()
  })
})

describe('whose trail it is', () => {
  it('shows a trail only to the reader it was made for', () => {
    expect(originFor(fromToday, reader)).toEqual(fromToday.trail)
    expect(originFor(fromToday, 'user:kim')).toBeUndefined()
    expect(originFor(fromToday, undefined)).toBeUndefined()
  })

  it("passes on no other reader's trail, and stores none while the reader is not known", () => {
    const form = { url: '/admin/jobs/new', origin: fromToday }
    expect(originOf('/admin/jobs/8', true, { ...form, here: { reader: 'user:kim', trail: undefined } })).toBeUndefined()
    expect(originOf('/admin/jobs/8', false, { ...today, here: { ...today.here, reader: undefined } })).toBeUndefined()
  })

  it('tells people and their organizations apart', () => {
    expect(originReader('user:sam', 'none')).toBe('user:sam')
    expect(originReader('user:sam', { id: 'a' })).not.toBe(originReader('user:sam', { id: 'b' }))
    expect(originReader('user:sam', 'unknown')).toBeUndefined()
  })
})

describe('trailTo', () => {
  it('names a record, whose own trail leaves that to its heading', () => {
    expect(trailTo({ basePath: '', address: { kind: 'record', resource: 'jobs', key: '7' }, resourceLabel: 'Jobs', recordTitle: 'Leak' })).toEqual([{ label: 'Jobs', href: '/jobs' }, { label: 'Leak', href: '/jobs/7' }])
  })

  it('names a record still loading by what it is, and one that could not load by its key', () => {
    const job = { basePath: '', address: { kind: 'record', resource: 'jobs', key: '7' }, resourceLabel: 'Jobs', singular: 'Job' } as const
    expect(trailTo({ ...job, recordLoading: true })?.at(-1)).toEqual({ label: 'Job', href: '/jobs/7' })
    expect(trailTo(job)?.at(-1)).toEqual({ label: '7', href: '/jobs/7' })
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
