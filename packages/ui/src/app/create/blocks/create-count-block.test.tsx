// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { CreateSessionProvider, type CreateSession } from '../create-session'
import { CreateCountBlock } from './create-count-block'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const node = { type: 'CreateCount', props: { name: 'count', label: 'How many', max: 20 }, children: [] }

// The session of a create page whose address asked for 2, telling each count the block sets
const sessionOf = (said: number[]) =>
  ({ resource: 'vms', noun: 'VM', collection: 'VMs', saving: false, onSubmit: () => {}, count: { value: 2, set: (count: number) => said.push(count) } }) as unknown as CreateSession

describe('CreateCountBlock', () => {
  it('keeps the count the address gives when React draws it twice, as StrictMode does', () => {
    const said: number[] = []
    const root = createRoot(document.createElement('div'))
    act(() => root.render(<StrictMode><CreateSessionProvider value={sessionOf(said)}><CreateCountBlock node={node} children={[]} slots={{}} /></CreateSessionProvider></StrictMode>))
    expect(said.at(-1)).toBe(2)
    // Hidden again, it counts one
    act(() => root.unmount())
    expect(said.at(-1)).toBe(1)
  })
})
