import type { AppAddress, ResourceModel } from '@protobase/schema'
import { ErrorBanner } from '../error-banner'
import { text as recordText } from '../record-messages'
import { FileViewerPage } from './file-viewer-page'
import { PageSkeleton } from './page-skeleton'
import { useDocumentUrl } from './use-document-url'
import type { ViewedDocument } from './viewed-document'

type DocumentPageProps = {
  model: ResourceModel
  recordKey: string
  /** The record, as its page loaded it. */
  record: Record<string, unknown>
  document: ViewedDocument
  /** Where the way back leads: the record page the document was opened from. */
  back: AppAddress
}

/** A record's document on the record's address with `?document=<name>`, shown as a file of the record is once it is read. */
export const DocumentPage = ({ model, recordKey, record, document, back }: DocumentPageProps) => {
  const { name, filename, type, viewer } = document
  const read = useDocumentUrl(model.name, recordKey, name)
  if (!read) return <PageSkeleton name={filename} />
  if ('error' in read) return <div className="p-8"><ErrorBanner title={recordText('couldNotLoad')} error={read.error} /></div>
  // Viewers keep what they read by `uri`, and a document is drawn anew each time it is read
  const file = { uri: read.url, name: filename, type, url: read.url }
  return <FileViewerPage model={model} record={record} viewed={{ field: name, file, ...(viewer && { viewer }) }} back={back} />
}
