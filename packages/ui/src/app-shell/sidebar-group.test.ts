import { createElement } from 'react'
import { Hash } from 'lucide-react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { NavRecord, ShownMark } from './nav'
import { SidebarGroup } from './sidebar-group'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })

const render = (records: NavRecord[], marks?: Record<string, ShownMark>) =>
  renderToStaticMarkup(createElement(SidebarGroup, { item: { id: 'channels', label: 'Channels', icon: Hash }, recent: { state: 'ready', records, ...(marks && { useMarks: () => marks }) }, mode: 'text-large', active: false }))

// The markup of one record's row, from its link to the end of it.
const rowOf = (html: string, id: string) => html.match(new RegExp(`<a href="/channels/${id}"[^]*?</a>`))![0]

describe('SidebarGroup', () => {
  it('draws a record without a status as its title alone, with no dot', () => {
    const html = render([{ id: 'general', label: 'general', href: '/channels/general', active: false }])
    expect(html).toContain('aria-label="general"')
    expect(html).toContain('title="general"')
    expect(html).not.toContain('data-tone')
  })

  it('draws what a record shows after its title inside its link, describing the link for screen readers', () => {
    const html = render([{ id: 'dm1', label: 'Ann', href: '/channels/dm1', content: createElement('span', null, 'Online, Busy'), active: false }])
    const row = rowOf(html, 'dm1')
    const described = row.match(/aria-describedby="([^"]+)"/)![1]
    expect(row).toContain(`id="${described}"`)
    expect(row).toMatch(/<span class="truncate">Ann<\/span><span id="[^"]+"[^>]*><span>Online, Busy<\/span><\/span>/)
    expect(rowOf(render([{ id: 'general', label: 'general', href: '/channels/general', active: false }]), 'general')).not.toContain('aria-describedby')
  })

  it('draws a record with a status with its dot, named in its label', () => {
    const html = render([{ id: 'o1', label: 'SO-1042', href: '/orders/o1', status: { label: 'picking', tone: 'warning', pulse: true }, active: false }])
    expect(html).toContain('aria-label="SO-1042, picking"')
    expect(html).toContain('data-tone="warning"')
    expect(html).toContain('data-pulse="true"')
  })

  it('draws each tone in a shape of its own, so a status does not rest on its colour alone', () => {
    const tones = ['neutral', 'info', 'success', 'warning', 'danger'] as const
    const html = render(tones.map((tone) => ({ id: tone, label: tone, href: `/channels/${tone}`, status: { label: tone, tone, pulse: false }, active: false })))
    const shapes = tones.map((tone) => rowOf(html, tone).match(/<svg[^>]*>(.*?)<\/svg>/)![1])
    expect(new Set(shapes).size).toBe(tones.length)
  })

  it('draws a record marked strong in bold, in the foreground colour, with its count at the end and its label in its name', () => {
    const html = render(
      [
        { id: 'general', label: 'general', href: '/channels/general', active: false },
        { id: 'random', label: 'random', href: '/channels/random', active: false },
      ],
      { general: { strong: true, count: 3, label: '3 mentions' } },
    )
    const general = rowOf(html, 'general')
    expect(general).toContain('aria-label="general, 3 mentions"')
    expect(general).toContain('title="general (3 mentions)"')
    expect(general).toContain('font-bold')
    expect(general).toContain('text-foreground')
    expect(general).not.toContain('text-muted-foreground')
    expect(general).toMatch(/<span class="[^"]*bg-danger-soft[^"]*">3<\/span>/)
    const random = rowOf(html, 'random')
    expect(random).toContain('font-medium')
    expect(random).toContain('text-muted-foreground')
    expect(random).not.toContain('bg-danger-soft')
    // The order of the records stays as the group's
    expect(html.indexOf('/channels/general')).toBeLessThan(html.indexOf('/channels/random'))
  })

  it('shows a count above 99 as 99+, and none at 0', () => {
    const records = [{ id: 'general', label: 'general', href: '/channels/general', active: false }]
    expect(rowOf(render(records, { general: { count: 120 } }), 'general')).toContain('>99+</span>')
    expect(rowOf(render(records, { general: { strong: true, count: 0 } }), 'general')).not.toContain('bg-danger-soft')
  })
})
