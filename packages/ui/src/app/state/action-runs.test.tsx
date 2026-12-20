// @vitest-environment jsdom
import { act, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { createActionRuns, useReportRun } from './action-runs'
import { StateStoresProvider } from './state-stores'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Report = ReturnType<typeof useReportRun>

// The reporter a page's blocks get, for the store around them
const reporterOf = (store: ReturnType<typeof createActionRuns>) => {
  let report: Report | undefined
  const Reporter = () => {
    report = useReportRun()
    return null
  }
  const Tree = () => {
    const stores = useMemo(() => ({ action: store }), [])
    return (
      <StateStoresProvider stores={stores}>
        <Reporter />
      </StateStoresProvider>
    )
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(<Tree />))
  return { report: report!, unmount: () => act(() => root.unmount()) }
}

describe('action runs', () => {
  it('read as idle before an action first runs, with no error', () => {
    const store = createActionRuns()
    expect([store.get(['save', 'running']), store.get(['save', 'failed']), store.get(['save', 'ran']), store.get(['save', 'error'])]).toEqual([false, false, false, undefined])
    expect(store.get(['save', 'constructor'])).toBeUndefined()
  })

  it('keep an action running until every run of it ends, and say how the last one went', () => {
    const store = createActionRuns()
    const { report, unmount } = reporterOf(store)
    report.started('save')
    report.started('save')
    report.ran('save')
    report.ended('save')
    expect([store.get(['save', 'running']), store.get(['save', 'ran'])]).toEqual([true, true])
    report.failed('save', new Error('Refused'))
    report.ended('save')
    expect([store.get(['save', 'running']), store.get(['save', 'failed']), store.get(['save', 'error'])]).toEqual([false, true, 'Refused'])
    report.started('save')
    expect([store.get(['save', 'running']), store.get(['save', 'failed']), store.get(['save', 'error'])]).toEqual([true, false, undefined])
    unmount()
  })
})
