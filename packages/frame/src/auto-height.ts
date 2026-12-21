/**
 * Tells the host how tall the frame's page is whenever it changes, so the host sizes the frame to it within its
 * declared range and the app's page scrolls, not the frame. It measures the content, the body down to its bottom margin,
 * not the root element, whose height is never less than the frame the host last sized, so the frame shrinks again when
 * its content does. Returns a function that stops it.
 */
export const reportHeight = (send: (height: number) => void, root: HTMLElement = document.documentElement) => {
  let last = -1
  const contentHeight = () => {
    const body = document.body
    if (!body) return root.scrollHeight
    return body.getBoundingClientRect().bottom + window.scrollY + (Number.parseFloat(getComputedStyle(body).marginBottom) || 0)
  }
  const measure = () => {
    const height = Math.ceil(contentHeight())
    if (height === last) return
    last = height
    send(height)
  }
  const observer = new ResizeObserver(measure)
  observer.observe(root)
  if (document.body) observer.observe(document.body)
  measure()
  return () => observer.disconnect()
}
