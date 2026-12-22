// How many times in a row the page may grow by the same step with nothing on it changed, before it counts as following
// the frame rather than the frame following it
const followedSteps = 10

/**
 * Tells the host how tall the frame's page is whenever it changes, so the host sizes the frame to it within its
 * declared range and the app's page scrolls, not the frame. The root element's own box holds floats and every margin,
 * and the body's scroll height what reaches out of a box and is not clipped; neither is held up by the height the host
 * last gave the frame, unless the page asks for its window's height, so it shrinks again when its content does. A box
 * placed against the page, such as a popover appended to the body, counts once it reaches past the window. A page made
 * taller than its window, such as `100vh` inside a margin, would grow with every answer: it stops once it only follows
 * the frame, until it grows by another step or something on it loads or comes to rest. Returns a function that stops it.
 */
export const reportHeight = (send: (height: number) => void, root: HTMLElement = document.documentElement) => {
  let last = -1
  let step = 0
  let steps = 0
  const placed = placedBoxes()
  // `counts`: growth with nothing on the page changed, which may only follow the frame. The same growth as the page
  // changes is a row of a list or a clock on a page that follows, so it neither counts nor starts the count again
  const measure = (counts: boolean) => {
    const height = Math.ceil(Math.max(contentHeight(root), placed.reach()))
    if (height === last) return
    const same = height - last === step
    if (!same) steps = 0
    if (!same || counts) steps += 1
    step = height - last
    if (step > 0 && steps > followedSteps) return
    last = height
    send(height)
  }
  // A box that moved with the window as it changed no longer counts
  const resizedWindow = () => {
    if (placed.windowChanged()) measure(true)
  }
  // Something on the page was loaded or came to rest, so what it measures is its own again
  const rest = () => {
    steps = 0
    measure(true)
  }
  const resized = new ResizeObserver(() => measure(true))
  resized.observe(root)
  if (document.body) resized.observe(document.body)
  const changed = new MutationObserver(() => measure(false))
  changed.observe(root, { childList: true, subtree: true, attributes: true, characterData: true })
  for (const event of changes) root.addEventListener(event, rest, true)
  window.addEventListener('resize', resizedWindow)
  measure(true)
  return () => {
    resized.disconnect()
    changed.disconnect()
    for (const event of changes) root.removeEventListener(event, rest, true)
    window.removeEventListener('resize', resizedWindow)
  }
}

const changes = ['load', 'transitionend', 'animationend'] as const

const contentHeight = (root: HTMLElement) => {
  const own = root.getBoundingClientRect().height
  const body = document.body
  return body ? Math.max(own, body.getBoundingClientRect().top + window.scrollY + body.scrollHeight) : own
}

// The steps browsers lay boxes out in, by which one that moves with the window may differ
const layoutUnit = 1 / 60

// The boxes that hold the frame up, each as far past the window as it was measured in, and those that move with it
type Found = { reaching: Map<Element, { over: number; window: number }>; following: Set<Element> }

// How far down the boxes placed against the page reach: the body's own children and those in its empty wrappers, where
// popover libraries put theirs. One counts from when it first reaches past the window until it goes or hides. A box
// placed by the window, such as at its bottom or as tall as it, never holds the frame up: one that is still as far past
// the window as the window grows moves with it, and counts no more until it goes or hides.
const placedBoxes = () => {
  let { reaching, following }: Found = { reaching: new Map(), following: new Set() }
  const reachOf = (box: Element) => box.getBoundingClientRect().bottom + window.scrollY
  // Unrounded, as a dialog centred on the page comes only half as far closer as the window grows
  const overOf = (box: Element) => reachOf(box) - window.innerHeight
  const lowest = (parent: Element, found: Found): number => Math.max(0, ...[...parent.children].map((box) => bottomOf(box, found)))
  const bottomOf = (box: Element, found: Found): number => {
    const { display, visibility, position, overflowY } = getComputedStyle(box)
    if (display === 'none') return 0
    if (box.getBoundingClientRect().height === 0) return overflowY === 'visible' && position !== 'fixed' ? lowest(box, found) : 0
    if (position !== 'absolute' || visibility === 'hidden') return 0
    if (following.has(box)) {
      found.following.add(box)
      return 0
    }
    if (Math.round(overOf(box)) <= 0 && !reaching.has(box)) return 0
    // Kept with the window it was measured in: what a box grows before the window's change is told is its own
    found.reaching.set(box, { over: overOf(box), window: window.innerHeight })
    return reachOf(box)
  }
  return {
    reach: () => {
      const found: Found = { reaching: new Map(), following: new Set() }
      const reach = document.body ? lowest(document.body, found) : 0
      ;({ reaching, following } = found)
      return reach
    },
    /** Tells the boxes that moved with the window from those that stayed; whether one moved. */
    windowChanged: () => {
      const moved = [...reaching].filter(([box, before]) => box.isConnected && window.innerHeight > before.window && Math.round(before.over) > 0 && overOf(box) > before.over - layoutUnit)
      for (const [box] of moved) following.add(box)
      for (const box of reaching.keys()) reaching.set(box, { over: overOf(box), window: window.innerHeight })
      return moved.length > 0
    },
  }
}
