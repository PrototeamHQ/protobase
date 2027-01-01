import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SelectInput, type LayoutChild, type LayoutNode } from '@protobase/layout'
import { Router } from '../../router'
import { InResource, ResourceOriginContext } from '../in-resource'
import { ToastProvider } from '../../../toasts/toast-provider'
import { PageParamsProvider } from '../page-params'
import { RenderNode } from '../render-node'
import { filledHref } from './link'
import { MetaContext } from '../../../data/meta-context'
import type { MetaData } from '../../../data/meta-data'

const node = (type: string, props: LayoutNode['props'] = {}, children: LayoutChild[] = []): LayoutNode => ({ type, props, children })
const html = (element: LayoutNode) => renderToStaticMarkup(<RenderNode node={element} />)
const look = 'class="font-medium text-primary-text hover:underline"'

describe('LinkBlock', () => {
  it('shows its text', () => {
    expect(html(node('Link', { href: 'mailto:a@example.com' }, ['Mail']))).toBe(`<a href="mailto:a@example.com" ${look}>Mail</a>`)
  })

  it('shows where it leads without children', () => {
    expect(html(node('Link', { href: 'mailto:a@example.com' }))).toBe(`<a href="mailto:a@example.com" ${look}>mailto:a@example.com</a>`)
  })

  it('shows where it leads when its children are only blank text', () => {
    expect(html(node('Link', { href: 'mailto:a@example.com' }, ['']))).toBe(`<a href="mailto:a@example.com" ${look}>mailto:a@example.com</a>`)
    expect(html(node('Link', { href: 'mailto:a@example.com' }, ['  ']))).toBe(`<a href="mailto:a@example.com" ${look}>mailto:a@example.com</a>`)
  })

  it('shows text and spans in order inside the link, in no paragraph', () => {
    const link = node('Link', { href: 'mailto:a@example.com' }, ['Mail ', node('Text', { as: 'span', className: 'font-semibold' }, ['Sam'])])
    expect(html(link)).toBe(`<a href="mailto:a@example.com" ${look}>Mail <span class="font-semibold">Sam</span></a>`)
  })

  it('takes a tooltip, as a Text does, filled from the page parameters', () => {
    expect(html(node('Link', { href: 'mailto:a@example.com', title: 'Writes to Sam' }, ['Mail']))).toBe(`<a href="mailto:a@example.com" class="font-medium text-primary-text hover:underline" title="Writes to Sam">Mail</a>`)
    const tree = SelectInput({ source: 'window', choices: [{ id: '7d', name: 'Last 7 days' }, { id: '30d', name: 'Last 30 days' }] })
    const markup = renderToStaticMarkup(
      <Router initialUrl="/claims?window=30d">
        <PageParamsProvider page="claims" tree={tree} given={{ window: '30d' }}>
          <RenderNode node={node('Text', { title: 'The last {{@params.window}}' }, ['Claims'])} />
        </PageParamsProvider>
      </Router>,
    )
    expect(markup).toBe('<p title="The last 30d">Claims</p>')
  })

  it('loads a path the server serves outside the app in this tab, and opens a web address in a new one', () => {
    expect(html(node('Link', { href: '/start' }, ['Finish signing up']))).toBe(`<a href="/start" ${look}>Finish signing up</a>`)
    expect(html(node('Link', { href: '/files/a.pdf', newTab: true }, ['Steps']))).toBe(`<a href="/files/a.pdf" ${look} target="_blank" rel="noreferrer">Steps</a>`)
    expect(html(node('Link', { href: 'https://example.com' }, ['Site']))).toBe(`<a href="https://example.com" ${look} target="_blank" rel="noreferrer">Site</a>`)
  })

  it("shows as text an href a record filled with a scheme that could run code, or that the app does not declare", () => {
    expect(html(node('Link', { href: 'javascript:alert(1)' }, ['Open']))).toBe('<span>Open</span>')
    expect(html(node('Link', { href: 'cursor://install' }, ['Cursor']))).toBe('<span>Cursor</span>')
  })

  it("fills its href from what is around it: a lone slot is the URL it holds, another's value is encoded into it", () => {
    const values: Record<string, unknown> = { '@data.workspace.slug': 'veld huis', install_url: 'https://editor.example/install?a=1' }
    const lookup = (path: string) => values[path]
    expect(filledHref('https://chat.example/new?workspace={{@data.workspace.slug}}', lookup)).toBe('https://chat.example/new?workspace=veld%20huis')
    expect(filledHref('{{install_url}}', lookup)).toBe('https://editor.example/install?a=1')
    expect(filledHref('{{missing}}', lookup)).toBe('')
    expect(filledHref('https://example.com', lookup)).toBe('https://example.com')
  })

  it('opens a scheme the app declares', () => {
    const markup = renderToStaticMarkup(
      <MetaContext.Provider value={{ linkSchemes: ['cursor'] } as unknown as MetaData}>
        <RenderNode node={node('Link', { href: 'cursor://install' }, ['Cursor'])} />
      </MetaContext.Provider>,
    )
    expect(markup).toBe(`<a href="cursor://install" ${look}>Cursor</a>`)
  })

  it('runs inline in the one paragraph of a Text', () => {
    expect(html(node('Text', {}, ['Write to ', node('Link', { href: 'mailto:a@example.com' }, ['Sam'])]))).toBe(`<p>Write to <a href="mailto:a@example.com" ${look}>Sam</a></p>`)
  })

  it('fills its address from the page parameters', () => {
    const tree = SelectInput({ source: 'window', choices: [{ id: '7d', name: 'Last 7 days' }, { id: '30d', name: 'Last 30 days' }] })
    const link = node('Link', { to: { kind: 'record', resource: 'windows', key: '{{@params.window}}' } }, ['Window'])
    const markup = renderToStaticMarkup(
      <Router initialUrl="/claims?window=30d">
        <PageParamsProvider page="claims" tree={tree} given={{ window: '30d' }}>
          <RenderNode node={link} />
        </PageParamsProvider>
      </Router>,
    )
    expect(markup).toBe(`<a href="/windows/30d" ${look}>Window</a>`)
  })

  it('carries a page parameter to another page', () => {
    const tree = SelectInput({ source: 'window', choices: [{ id: '7d', name: 'Last 7 days' }, { id: '30d', name: 'Last 30 days' }] })
    const link = node('Link', { to: { kind: 'page', page: 'payouts', params: { window: '{{@params.window}}' } } }, ['Payouts'])
    const markup = renderToStaticMarkup(
      <Router initialUrl="/claims?window=30d">
        <PageParamsProvider page="claims" tree={tree} given={{ window: '30d' }}>
          <RenderNode node={link} />
        </PageParamsProvider>
      </Router>,
    )
    expect(markup).toBe(`<a href="/payouts?window=30d" ${look}>Payouts</a>`)
  })

  it("draws a source's link to a resource the app does not draw from that source as the same link, with no address, and keeps one to its own", () => {
    const billing = { url: 'https://billing.example.com/api/v1', label: 'Billing', resources: ['invoices'] }
    const originOf = (resource: string) => ({ source: billing.resources.includes(resource) ? billing : undefined, texts: undefined })
    const inBilling = (link: LayoutNode) =>
      renderToStaticMarkup(
        <Router initialUrl="/invoices/7">
          <ToastProvider>
            <ResourceOriginContext.Provider value={originOf}>
              <InResource resource="invoices">
                <RenderNode node={link} />
              </InResource>
            </ResourceOriginContext.Provider>
          </ToastProvider>
        </Router>,
      )
    expect(inBilling(node('Link', { to: { kind: 'record', resource: 'customers', key: 12 } }, ['Customer']))).toContain(`<a role="link" tabindex="0" ${look}>Customer</a><div`)
    expect(inBilling(node('Link', { to: { kind: 'record', resource: 'invoices', key: 8 } }, ['Invoice']))).toContain(`<a href="/invoices/8" ${look}>Invoice</a><div`)
  })
})
