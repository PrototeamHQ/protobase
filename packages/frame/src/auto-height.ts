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
    const height = Math.ceil(Math.max(contentHeight(root), placed()))
    if (height === last) return
    const same = height - last === step
    if (!same) steps = 0
    if (!same || counts) steps += 1
    step = height - last
    if (step > 0 && steps > followedSteps) return
    last = height
    send(height)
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
  measure(true)
  return () => {
    resized.disconnect()
    changed.disconnect()
    for (const event of changes) root.removeEventListener(event, rest, true)
  }
}

const changes = ['load', 'transitionend', 'animationend'] as const

const contentHeight = (root: HTMLElement) => {
  const own = root.getBoundingClientRect().height
  const body = document.body
  return body ? Math.max(own, body.getBoundingClientRect().top + window.scrollY + body.scrollHeight) : own
}

// How far down the boxes placed against the page reach: the body's own children and those in its empty wrappers, where
// popover libraries put theirs. One counts from when it first reaches past the window until it goes, so a box at the
// window's bottom, which moves with the frame, never holds the frame up.
const placedBoxes = () => {
  const reaching = new WeakSet<Element>()
  const bottomOf = (box: Element): number => {
    const { bottom, height } = box.getBoundingClientRect()
    const { position, overflowY } = getComputedStyle(box)
    if (height === 0) {
      reaching.delete(box)
      return overflowY === 'visible' && position !== 'fixed' ? lowest(box) : 0
    }
    if (position !== 'absolute') return 0
    const reach = bottom + window.scrollY
    if (Math.round(reach) > window.innerHeight) reaching.add(box)
    return reaching.has(box) ? reach : 0
  }
  const lowest = (parent: Element) => Math.max(0, ...[...parent.children].map(bottomOf))
  return () => (document.body ? lowest(document.body) : 0)
}
