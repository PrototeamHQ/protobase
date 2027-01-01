import { encode } from 'uqr'

const size = { width: 640, height: 480 }

/** For stories: gives the page a camera that holds `text` as a QR code in the middle of its picture, until the function it returns. */
export const holdBeforeCamera = (text: string) => {
  const canvas = Object.assign(document.createElement('canvas'), size)
  const context = canvas.getContext('2d')!
  const qr = encode(text, { border: 4 })
  const module = Math.floor((size.height * 0.6) / qr.size)
  const [left, top] = [(size.width - qr.size * module) / 2, (size.height - qr.size * module) / 2]
  const draw = () => {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, size.width, size.height)
    context.fillStyle = '#000'
    qr.data.forEach((row, y) => row.forEach((dark, x) => dark && context.fillRect(left + x * module, top + y * module, module, module)))
  }
  draw()
  // A canvas sends a picture only when it is drawn on
  const drawing = setInterval(draw, 100)
  const own = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => canvas.captureStream(10) } })
  return () => {
    clearInterval(drawing)
    if (own) Object.defineProperty(navigator, 'mediaDevices', own)
    else Reflect.deleteProperty(navigator, 'mediaDevices')
  }
}
