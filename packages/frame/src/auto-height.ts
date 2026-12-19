/**
 * Tells the host how tall the frame's page is whenever it changes, so the host sizes the frame to it within its
 * declared range and the app's page scrolls, not the frame. Returns a function that stops it.
 */
export const reportHeight = (send: (height: number) => void, root: HTMLElement = document.documentElement) => {
  let last = -1
  const measure = () => {
    const height = Math.ceil(root.scrollHeight)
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
