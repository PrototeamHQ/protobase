// @vitest-environment jsdom
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { AnchoredAsk } from './anchored-ask'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A button that asks a small question with a box to type in, whose owner draws again on each `tick`
const Owner = ({ tick, open }: { tick: number; open: boolean }) => {
  const anchor = useRef<HTMLSpanElement>(null)
  const [, setClosed] = useState(0)
  return (
    <span ref={anchor} data-tick={tick}>
      <button type="button">Rename</button>
      {open && (
        <AnchoredAsk anchor={anchor} title="Rename" actions={<button type="button">Save</button>} onClose={() => setClosed((count) => count + 1)}>
          <input aria-label="Name" />
        </AnchoredAsk>
      )}
    </span>
  )
}

describe('AnchoredAsk', () => {
  it('keeps the focus in its own box as its owner draws again, and gives it back as it closes', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    act(() => root.render(<Owner tick={0} open={false} />))
    const button = host.querySelector('button')!
    button.focus()
    // Drawn twice, as the anchor is set once the owner first drew
    act(() => root.render(<Owner tick={0} open />))
    act(() => root.render(<Owner tick={1} open />))
    const box = host.querySelector<HTMLInputElement>('input[aria-label="Name"]')!
    box.focus()
    act(() => root.render(<Owner tick={2} open />))
    expect(document.activeElement).toBe(box)
    act(() => root.render(<Owner tick={3} open={false} />))
    expect(document.activeElement).toBe(button)
    act(() => root.unmount())
    host.remove()
  })

  it('takes the focus once it is placed, as a browser focuses no hidden element', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    // How the panel looked each time it was focused: jsdom focuses a hidden element, a browser does not
    const seen: string[] = []
    const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'dialog') seen.push(this.style.visibility)
    })
    act(() => root.render(<Owner tick={0} open={false} />))
    act(() => root.render(<Owner tick={0} open />))
    act(() => root.render(<Owner tick={1} open />))
    expect(seen).toEqual(['visible'])
    focus.mockRestore()
    act(() => root.unmount())
    host.remove()
  })
})

