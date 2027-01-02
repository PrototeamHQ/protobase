import { view } from '@protobase/schema'
import type { formDocuments } from './data'

export const formDocumentsView = view<typeof formDocuments>('form_documents')
  .nav({ hidden: true })
  .title((r) => r.id)
  .names({ singular: 'PDF of a form', plural: 'PDFs of forms' })
  .fields((r) => ({ template_id: r.template_id.label('Form'), version_id: r.version_id.label('Version'), file: r.file.label('PDF') }))
  .list((r) => ({ columns: [r.template_id, r.version_id, r.file] }))
