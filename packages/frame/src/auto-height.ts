// How many times in a row the page may grow by the same step with nothing on it changed, before it counts as following
// the frame rather than the frame following it
const followedSteps = 10

/**
 * Tells the host how tall the frame's page is whenever it changes, so the host sizes the frame to it within its
 * declared range and the app's page scrolls, not the frame. The root element's own box holds floats and every margin,
 * and the body's scroll height what reaches out of a box and is not clipped; neither is held up by the height the host
 * last gave the frame, unless the page asks for its window's height, so it shrinks again when its content does. A page made taller than its window, such as `100vh`
 * inside a margin, would grow with every answer: it stops once it only follows the frame, until something on it
 * changes. Returns a function that stops it.
 */
export const reportHeight = (send: (height: number) => void, root: HTMLElement = document.documentElement) => {
  let last = -1
  let step = 0
  let steps = 0
  const measure = () => {
    const height = Math.ceil(contentHeight(root))
    if (height === last) return
    steps = height - last === step ? steps + 1 : 1
    step = height - last
    if (step > 0 && steps > followedSteps) return
    last = height
    send(height)
  }
  // Something on the page changed, was loaded or came to rest, so what it measures is its own again
  const change = () => {
    steps = 0
    measure()
  }
  const resized = new ResizeObserver(measure)
  resized.observe(root)
  if (document.body) resized.observe(document.body)
  const changed = new MutationObserver(change)
  changed.observe(root, { childList: true, subtree: true, attributes: true, characterData: true })
  for (const event of changes) root.addEventListener(event, change, true)
  measure()
  return () => {
    resized.disconnect()
    changed.disconnect()
    for (const event of changes) root.removeEventListener(event, change, true)
  }
}

const changes = ['load', 'transitionend', 'animationend'] as const

const contentHeight = (root: HTMLElement) => {
  const own = root.getBoundingClientRect().height
  const body = document.body
  return body ? Math.max(own, body.getBoundingClientRect().top + window.scrollY + body.scrollHeight) : own
}
