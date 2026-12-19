// The overview's order spread: each order of the last ones a dot, by when it was made and its total, coloured by its
// status in the app's theme. Clicking a dot opens the order. It runs in a sandboxed frame and gets its rows from the
// app; it fetches nothing itself.
import { connect, type FrameClient } from '@protobase/frame'
import { dotAt, layoutDots, type Dot } from './spread'

const frame: FrameClient = await connect()
const canvas = document.createElement('canvas')
canvas.style.cssText = 'display:block;width:100%;height:300px;cursor:pointer'
canvas.setAttribute('role', 'img')
canvas.setAttribute('aria-label', String(frame.props.label ?? 'Orders by date and total'))
document.body.style.margin = '0'
document.body.append(canvas)

let dots: Dot[] = []

const draw = () => {
  const scale = window.devicePixelRatio || 1
  const { width, height } = canvas.getBoundingClientRect()
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')!
  context.scale(scale, scale)
  const style = getComputedStyle(document.documentElement)
  const color = (token: string, fallback: string) => style.getPropertyValue(token).trim() || fallback
  dots = layoutDots(frame.reads.orders ?? [], { width, height })
  context.clearRect(0, 0, width, height)
  for (const dot of dots) {
    context.beginPath()
    context.arc(dot.x, dot.y, 4, 0, Math.PI * 2)
    context.fillStyle = dot.status === 'delivered' ? color('--color-success', '#16a34a') : dot.status === 'draft' ? color('--color-muted-foreground', '#71717a') : color('--color-primary', '#2563eb')
    context.fill()
  }
}

canvas.addEventListener('click', (event) => {
  const box = canvas.getBoundingClientRect()
  const hit = dotAt(dots, event.clientX - box.left, event.clientY - box.top)
  if (hit) frame.navigate({ to: { kind: 'record', resource: 'orders', key: hit.key } }, { newTab: event.metaKey || event.ctrlKey })
})

frame.on('reads', draw)
frame.on('theme', draw)
frame.on('size', draw)
draw()
