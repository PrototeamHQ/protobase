import { describe, expect, it } from 'vitest'
import { Link, Page } from './blocks'
import { pageProblems } from './check-page'
import type { LayoutNode } from './node'
import { prunePage, type CallerAccess } from './prune-page'

const tree = Page({ title: 'Shop', children: Link({ href: '/sign-in', via: { function: 'open-app', body: { app: 'shop' } }, children: 'Open shop' }) })
const model = { name: 'home', title: 'Shop', tree }

describe('a link with a call on the side', () => {
  it("names a function the app has", () => {
    expect(pageProblems(model, { models: {}, actions: () => new Set(), functions: new Set(['open-app']) })).toEqual([])
    expect(pageProblems(model, { models: {}, actions: () => new Set(), functions: new Set() })).toContain('<Page> › <Link>: via: no function "open-app"; add functions/open-app.ts')
  })

  it('goes where it leads by itself for a caller who may not make the call', () => {
    const access = (functions: string[]): CallerAccess => ({ models: {}, permissions: {}, actions: () => new Set(), functions: (name) => functions.includes(name) })
    const link = (allowed: string[]) => (prunePage(model, [], access(allowed))!.tree.children[0] as LayoutNode).props
    expect(link(['open-app']).via).toEqual({ function: 'open-app', body: { app: 'shop' } })
    expect(link([]).via).toBeUndefined()
    expect(link([]).href).toBe('/sign-in')
  })
})
