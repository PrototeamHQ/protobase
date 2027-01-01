import { nearestFirst, type FoundCode } from './nearest-first'
import { printedCode } from './printed-code'

/** The codes on a product, a shelf, a type plate or a form, and a QR code. Not UPC-E, which some readers give as the longer code it stands for. */
const formats = ['ean_13', 'ean_8', 'upc_a', 'code_39', 'code_128', 'data_matrix', 'qr_code'] as const

/** Reads the text of every code in the picture a video shows, the one nearest its middle first. */
export type CodeReader = (video: HTMLVideoElement) => Promise<string[]>

type Detector = { detect: (source: HTMLVideoElement) => Promise<FoundCode[]> }
type BrowserDetector = { new (options: { formats: readonly string[] }): Detector; getSupportedFormats: () => Promise<string[]> }

const readerOf =
  (detector: Detector): CodeReader =>
  async (video) =>
    nearestFirst(await detector.detect(video), { width: video.videoWidth, height: video.videoHeight }).map(printedCode)

/**
 * The browser's own reader (`BarcodeDetector`) where it has one that knows these codes, as Chrome on Android does;
 * elsewhere, as on an iPhone, a decoder that is fetched only then, from the app itself.
 */
export const loadCodeReader = async (own = (globalThis as { BarcodeDetector?: BrowserDetector }).BarcodeDetector): Promise<CodeReader> => {
  const known = own ? await own.getSupportedFormats() : []
  if (own && formats.every((format) => known.includes(format))) return readerOf(new own({ formats }))
  const { brought } = await import('./brought-reader')
  return readerOf(brought(formats))
}
