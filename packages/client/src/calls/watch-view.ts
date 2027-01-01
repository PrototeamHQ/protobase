import type { Call } from './join-call'

const settleMs = 200

/** Tells the sender how large the element shows the video, or that nobody sees it, until the returned function stops it. */
export const watchView = (call: Pick<Call, 'view'>, sid: string, element: HTMLElement) => {
  let seen = false
  let told = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const tell = () => {
    const scale = Math.min(2, devicePixelRatio)
    const size = seen && !document.hidden && element.clientWidth && element.clientHeight ? { width: Math.round(element.clientWidth * scale), height: Math.round(element.clientHeight * scale) } : 'hidden'
    if (told === JSON.stringify(size)) return
    told = JSON.stringify(size)
    call.view([sid], size)
  }
  const changed = () => {
    clearTimeout(timer)
    timer = setTimeout(tell, settleMs)
  }
  const visible = new IntersectionObserver((entries) => {
    seen = entries.at(-1)!.isIntersecting
    changed()
  })
  const sized = new ResizeObserver(changed)
  visible.observe(element)
  sized.observe(element)
  document.addEventListener('visibilitychange', changed)
  return () => {
    clearTimeout(timer)
    visible.disconnect()
    sized.disconnect()
    document.removeEventListener('visibilitychange', changed)
  }
}
