// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import type { LayoutRecord } from '../pages/record-scope'
import type { PendingFrameAction } from './frame-action'
import { useFrameActions } from './frame-element'

// Each prompt ends at once, as a run that needs no question does, saying which it was
const ran: string[] = []
vi.mock('./frame-action', () => ({
  FrameAction: ({ pending }: { pending: PendingFrameAction }) => {
    useEffect(() => {
      ran.push(pending.name)
      pending.done({ ok: true })
    }, [pending])
    return null
  },
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

describe("a frame's actions", () => {
  it('run one after another, each answered, when the frame asks for several at once', async () => {
    const record = { model: { name: 'tasks' }, key: '1', record: { id: 1 } } as unknown as LayoutRecord
    let host: ReturnType<typeof useFrameActions> | undefined
    const Probe = () => {
      host = useFrameActions(() => record)
      return <>{host.prompts}</>
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Probe />))
    let asked: Promise<unknown[]> | undefined
    // React draws each prompt in turn once the work act holds is done, so the answers come after it
    await act(async () => {
      asked = Promise.all(['start', 'stop'].map((name) => host!.action({ name } as never)))
    })
    for (const _ of ['start', 'stop']) await act(async () => new Promise((settle) => setTimeout(settle, 0)))
    expect(ran).toEqual(['start', 'stop'])
    expect(await asked).toEqual([{ ok: true }, { ok: true }])
    root.unmount()
  })
})
