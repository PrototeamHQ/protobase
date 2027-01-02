import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** An element of a pin's own that holds what it asks, moved as it is to where it shows. */
const useHost = () =>
  useState(() => {
    const host = document.createElement('div')
    host.className = 'flex flex-col gap-4'
    return host
  })[0]

/**
 * What a pin holds, drawn once: `contents` stays mounted while `Slot` moves from behind a number to a dialog or onto the
 * picture, so an upload under way, a chosen file or anything else a field keeps itself goes along.
 */
export const usePinContents = (children: ReactNode) => {
  const host = useHost()
  return { slot: <Slot host={host} />, contents: createPortal(children, host) }
}

const Slot = ({ host }: { host: HTMLElement }) => {
  const place = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => place.current!.append(host), [host])
  return <div ref={place} />
}
