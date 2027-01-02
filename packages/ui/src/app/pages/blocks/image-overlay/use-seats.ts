import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { spreadPins } from './spread-pins'

type Seats = { pins: readonly string[]; moves: ReadonlyMap<string, number>; below: number }

// Where the layout puts it, without the move that keeps it off another: `translate` is not part of `offsetTop`
const boxOf = (element: HTMLElement) => {
  const share = (name: 'beforeX' | 'beforeY') => Number(element.dataset[name] ?? 0)
  return { left: element.offsetLeft - share('beforeX') * element.offsetWidth, top: element.offsetTop - share('beforeY') * element.offsetHeight, width: element.offsetWidth, height: element.offsetHeight }
}

/**
 * What the pins draw in `frame`: in the order the page holds them, which is the one they are written in, how far each
 * moves so none covers another, and how far the last reaches `below` the picture. Measured again as any changes size.
 */
export const useSeats = (frame: RefObject<HTMLElement | null>) => {
  const elements = useRef(new Map<string, HTMLElement>())
  const observer = useRef<ResizeObserver>(undefined)
  const [seats, setSeats] = useState<Seats>({ pins: [], moves: new Map(), below: 0 })
  const arrange = useCallback(() => {
    if (!frame.current) return
    const height = frame.current.offsetHeight
    const drawn = [...elements.current].sort(([, one], [, other]) => (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    const boxes = drawn.map(([, element]) => boxOf(element))
    const moves = spreadPins(boxes, height)
    const bottoms = boxes.map((box, at) => box.top + moves[at]! + box.height)
    setSeats({ pins: drawn.map(([pin]) => pin), moves: new Map(drawn.map(([pin], at) => [pin, moves[at]!])), below: Math.max(0, ...bottoms.map((bottom) => bottom - height)) })
  }, [frame])
  // Once for all the pins that come or go together
  const due = useRef(false)
  const arrangeSoon = useCallback(() => {
    if (due.current) return
    due.current = true
    queueMicrotask(() => {
      due.current = false
      arrange()
    })
  }, [arrange])
  useEffect(() => {
    observer.current = new ResizeObserver(arrange)
    if (frame.current) observer.current.observe(frame.current)
    for (const element of elements.current.values()) observer.current.observe(element)
    return () => observer.current?.disconnect()
  }, [arrange, frame])
  const seat = useCallback((pin: string, element: HTMLElement) => {
    elements.current.set(pin, element)
    observer.current?.observe(element)
    arrangeSoon()
    return () => {
      elements.current.delete(pin)
      observer.current?.unobserve(element)
      arrangeSoon()
    }
  }, [arrangeSoon])
  return { ...seats, seat }
}
