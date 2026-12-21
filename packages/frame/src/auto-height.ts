/**
 * Tells the host how tall the frame's page is whenever it changes, so the host sizes the frame to it within its
 * declared range and the app's page scrolls, not the frame. It measures the content, down to the lowest bottom edge of
 * the body or anything in it with its bottom margin, so a float, a child taller than its box and a last margin that
 * collapses through the body all count; not the root element, whose height is never less than the frame the host last
 * sized, so the frame shrinks again when its content does. Returns a function that stops it.
 */
export const reportHeight = (send: (height: number) => void, root: HTMLElement = document.documentElement) => {
  let last = -1
  const measure = () => {
    const height = Math.ceil(contentHeight(root))
    if (height === last) return
    last = height
    send(height)
  }
  // A size the content changes: the root's and the body's boxes, what is added, taken out or restyled, a loaded image
  const resized = new ResizeObserver(measure)
  resized.observe(root)
  if (document.body) resized.observe(document.body)
  const changed = new MutationObserver(measure)
  changed.observe(root, { childList: true, subtree: true, attributes: true, characterData: true })
  root.addEventListener('load', measure, true)
  measure()
  return () => {
    resized.disconnect()
    changed.disconnect()
    root.removeEventListener('load', measure, true)
  }
}

// The lowest bottom edge of the body and what it holds, each with its bottom margin, from the page's top
const contentHeight = (root: HTMLElement) => {
  const body = document.body
  if (!body) return root.scrollHeight
  let bottom = 0
  for (const element of [body, ...body.querySelectorAll('*')]) {
    const box = element.getBoundingClientRect()
    if (box.width === 0 && box.height === 0) continue
    bottom = Math.max(bottom, box.bottom + (Number.parseFloat(getComputedStyle(element).marginBottom) || 0))
  }
  return bottom + window.scrollY
}
