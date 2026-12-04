import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createClient } from '@protobase/client'
import type { LayoutNode } from '@protobase/layout'
import { f, resource } from '@protobase/schema'
import { ApiProvider } from '../../../data/api-provider'
import { MetaContext } from '../../../data/meta-context'
import type { MetaData } from '../../../data/meta-data'
import { LayoutListScope } from '../layout-list'
import { RecordScope } from '../record-scope'
import { RenderNode } from '../render-node'

const changes = resource('changes')
  .table('changes')
  .fields({ id: f.integer().readOnly(), patch: f.text().optional() })
  .primaryKey((r) => r.id)
  .toModel()
const comments = resource('comments')
  .table('comments')
  .fields({ id: f.integer().readOnly(), file: f.text(), at_line: f.integer(), side: f.text().optional(), author: f.text(), body: f.text() })
  .primaryKey((r) => r.id)
  .toModel()
const meta = { resources: { changes, comments }, views: {} } as unknown as MetaData

const html = (patch: string | null, props: LayoutNode['props'] = {}, notes: Record<string, unknown>[] = []) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ApiProvider client={createClient()}>
        <MetaContext.Provider value={meta}>
          <RecordScope value={{ model: changes, record: { id: 1, patch }, key: '1' }}>
            <LayoutListScope value={{ model: comments, items: notes }}>
              <RenderNode node={{ type: 'Diff', props: { source: 'patch', ...props }, children: [] }} />
            </LayoutListScope>
          </RecordScope>
        </MetaContext.Provider>
      </ApiProvider>
    </QueryClientProvider>,
  )

const twoFiles = '--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-one\n+two\n--- a/b.ts\n+++ b/b.ts\n@@ -4 +4 @@\n-three\n+four\n'

describe('Diff on the web', () => {
  it('draws each file of the patch under its name', () => {
    const drawn = html(twoFiles)
    expect(drawn).toContain('a.ts</span>')
    expect(drawn).toContain('b.ts</span>')
    expect(drawn.match(/md:hidden/g)).toHaveLength(2)
  })

  it('draws a quoted rename-only file before an ordinary one under its decoded name', () => {
    const drawn = html('diff --git "a/old name.txt" "b/caf\\303\\251 menu.txt"\nsimilarity index 100%\nrename from "old name.txt"\nrename to "caf\\303\\251 menu.txt"\n' + twoFiles)
    expect(drawn).toContain('café menu.txt</span>')
    expect(drawn.match(/<span class="min-w-0 flex-1 truncate[^>]*>([^<]*)<\/span>/g)).toHaveLength(3)
    expect(drawn).toContain('a.ts</span>')
  })

  it('shows text that is no patch as it is', () => {
    expect(html('Ship <it>')).toMatch(/^<pre [^>]*>Ship &lt;it&gt;<\/pre>$/)
  })

  it('shows emptyText for an empty field, and nothing without it', () => {
    expect(html(null, { emptyText: 'No changes' })).toMatch(/^<p [^>]*>No changes<\/p>$/)
    expect(html('')).toBe('')
  })

  it('draws each note of the list around it under its line, and a note away from the patch after it with where it is', () => {
    const notes = { path: 'file', line: 'at_line', side: 'side', author: 'author', text: 'body' }
    const drawn = html(twoFiles, { notes }, [
      { id: 1, file: 'a.ts', at_line: 1, side: 'new', author: 'Ada', body: 'Why two?' },
      { id: 2, file: 'b.ts', at_line: 4, side: 'old', author: 'Bo', body: 'Three was right.' },
      { id: 3, file: 'c.ts', at_line: 9, side: 'new', author: 'Cy', body: 'Not in this patch.' },
    ])
    const unified = drawn.split('md:hidden')
    expect(unified[1]).toMatch(/two<\/span><\/div><div [^>]*><div [^>]*><span [^>]*>Ada<\/span><\/div><p [^>]*>Why two\?<\/p>/)
    expect(unified[2]).toMatch(/three<\/span><\/div><div [^>]*><div [^>]*><span [^>]*>Bo<\/span><\/div><p [^>]*>Three was right\.<\/p>/)
    expect(drawn).toMatch(/c\.ts:9<\/span><span [^>]*>Cy<\/span><\/div><p [^>]*>Not in this patch\.<\/p><\/div><\/div>$/)
  })

  it('draws no notes without the notes prop, the list around it unread', () => {
    expect(html(twoFiles, {}, [{ id: 1, file: 'a.ts', at_line: 1, side: 'new', author: 'Ada', body: 'Why two?' }])).not.toContain('Why two?')
  })
})
