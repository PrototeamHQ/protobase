import { BarcodeDetector, prepareZXingModule, type BarcodeFormat } from 'barcode-detector/ponyfill'
import readerWasm from 'zxing-wasm/reader/zxing_reader.wasm?url'

// The decoder asks a public server for its file unless told where it is: the app's build gives it an address of its own.
prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? readerWasm : prefix + path) } })

export const brought = (formats: readonly BarcodeFormat[]) => new BarcodeDetector({ formats: [...formats] })
