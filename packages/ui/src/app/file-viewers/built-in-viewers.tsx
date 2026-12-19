import { lazy, Suspense, type ComponentType } from 'react'
import { viewerFor, type FileViewer, type FileViewerProps } from './file-viewer'
import { imageTypes } from './image/image-types'
import { PageSkeleton } from './page-skeleton'

// Each viewer's code is a chunk of its own, pdf.js with the PDF viewer's, which the app loads only when a file of its
// type opens, the file's page skeleton showing meanwhile.
const lazyViewer = (load: () => Promise<ComponentType<FileViewerProps>>): FileViewer => {
  const Viewer = lazy(() => load().then((component) => ({ default: component })))
  const LazyViewer = (props: FileViewerProps) => (
    <Suspense fallback={<PageSkeleton name={props.file.name} />}>
      <Viewer {...props} />
    </Suspense>
  )
  return { component: LazyViewer }
}

const html = lazyViewer(() => import('./html-viewer').then((module) => module.HtmlViewer))
const pdf = lazyViewer(() => import('./pdf/pdf-view').then((module) => module.PdfView))
const image = lazyViewer(() => import('./image/image-view').then((module) => module.ImageView))
const markdown = lazyViewer(() => import('./markdown/markdown-viewer').then((module) => module.MarkdownViewer))

/** The viewers Protobase brings itself: HTML and Markdown files in a sandboxed frame, PDF files page by page, and images. */
export const builtInViewers: Readonly<Record<string, FileViewer>> = {
  'text/html': html,
  'text/markdown': markdown,
  'application/pdf': pdf,
  ...Object.fromEntries(imageTypes.map((type) => [type, image])),
}

/** Protobase's viewer for a file's media type, if it has one. */
export const fileViewerFor = (type: string) => viewerFor(builtInViewers, type)
