import { f, resource } from '@protobase/schema'

/** forms.documents: a PDF the guidance of a published version opens, written by the database from the version. Unique: (version_id, file) */
export const formDocuments = resource('form_documents')
  .table('forms.documents')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    template_id: f.relation('form_templates').readOnly().filterable(),
    version_id: f.relation('form_versions').readOnly().filterable(),
    file: f.file().readOnly(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .parent((r) => r.version_id, 'read')
  .access({ create: () => false, update: () => false, delete: () => false })
