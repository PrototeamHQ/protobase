import { useRef } from 'react'
import { Spinner } from '../../../primitives/spinner'
import type { FileViewerProps } from '../file-viewer'
import { PdfPage } from './pdf-page'
import { useElementWidth } from './use-element-width'
import { usePdfDocument } from './use-pdf-document'

/**
 * Protobase's viewer for PDF files: the pages one under the other, as wide as the page allows up to 60rem, on the page,
 * which scrolls as it does for any record; a file pdf.js cannot read throws, so the viewer page offers the download.
 */
export const PdfView = ({ file }: FileViewerProps) => {
  const loaded = usePdfDocument(file.url)
  const measured = useRef<HTMLDivElement>(null)
  const width = useElementWidth(measured)
  if (loaded && 'error' in loaded) throw loaded.error
  return (
    <div className="flex flex-col items-center gap-4 bg-muted p-4">
      <div ref={measured} className="w-full max-w-[60rem]" />
      {loaded && width !== undefined ? (
        Array.from({ length: loaded.document.numPages }, (_, index) => <PdfPage key={index} document={loaded.document} number={index + 1} width={width} />)
      ) : (
        <Spinner />
      )}
    </div>
  )
}
