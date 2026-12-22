// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { useReportRun } from './action-runs'
import { TreeRendering } from '../pages/render-node'
import { PageStateStores } from './page-state'
import { useStateStores, type StateStores } from './state-stores'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// What a tree's blocks get: the stores around them and the reporter of their actions' runs
const seen: { stores?: StateStores; report?: ReturnType<typeof useReportRun> } = {}
const Probe = () => {
  seen.stores = useStateStores()
  seen.report = useReportRun()
  return null
}

describe('the page state stores', () => {
  it('are a page’s own, so a page opened again reads none of its earlier runs', () => {
    const root = createRoot(document.createElement('div'))
    act(() => root.render(<PageStateStores key="first"><Probe /></PageStateStores>))
    act(() => seen.report!.ran('merge'))
    expect(seen.stores!.action!.get(['merge', 'ran'])).toBe(true)
    act(() => root.render(<PageStateStores key="again"><Probe /></PageStateStores>))
    expect(seen.stores!.action!.get(['merge', 'ran'])).toBe(false)
    act(() => root.unmount())
  })

  it('of the outermost tree serve a tree inside it, such as a dialog the page opens', () => {
    const root = createRoot(document.createElement('div'))
    let outer: StateStores | undefined
    const Outer = () => {
      outer = useStateStores()
      return (
        <PageStateStores>
          <Probe />
        </PageStateStores>
      )
    }
    act(() => root.render(<PageStateStores><Outer /></PageStateStores>))
    expect(seen.stores!.action).toBe(outer!.action)
    act(() => root.unmount())
  })

  it('are none around the whole app, where the renderer is given once, so no page shares another’s', () => {
    const root = createRoot(document.createElement('div'))
    act(() => root.render(<TreeRendering><Probe /></TreeRendering>))
    expect(seen.stores!.action).toBeUndefined()
    act(() => root.unmount())
  })
})
