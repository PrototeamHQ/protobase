import { useMemo } from 'react'
import type { FileViewerProps } from '../file-viewer'
import { HtmlFrame } from '../html-frame'
import { PageSkeleton } from '../page-skeleton'
import { useFileText } from '../use-file-text'
import { useFrameLinks } from '../use-frame-links'
import { useSiblingPage } from '../use-sibling-page'
import { markdownPage } from './markdown-page'

/**
 * Protobase's viewer for Markdown files: the text rendered as a page in an `HtmlFrame`, as the HTML viewer shows a page,
 * with its images and links resolved to its siblings. A file it cannot read throws, so the viewer page offers the
 * download instead.
 */
export const MarkdownViewer = ({ file, siblings }: FileViewerProps) => {
  const read = useFileText(file)
  const html = useMemo(() => (read.data === undefined ? undefined : markdownPage(read.data)), [read.data])
  const { address, follow } = useFrameLinks()
  const page = useSiblingPage(html, siblings, address)
  if (read.error) throw read.error
  if (!page) return <PageSkeleton name={file.name} />
  return <HtmlFrame html={page.html} title={file.name} links={page.links} onLink={follow} />
}
