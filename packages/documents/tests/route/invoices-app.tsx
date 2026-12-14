/** @jsxImportSource @protobase/layout */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Kysely } from 'kysely'
import { RecordsIterator, ReferenceManyField, TextField } from '@protobase/layout'
import { f, resource, type AccessContext } from '@protobase/schema'
import { createAdmin, type DocumentRenderer } from '@protobase/server'
import { localFiles } from '@protobase/server/internal'
import { testAuthenticator } from '../../../../test-support/server'
import { openSnapshotDb } from '../../../../test-support/sql-snapshot'
import { Document, Page, Text } from '../../src/blocks'
import { document } from '../../src/document'
import renderer from '../../src/server'

// An app whose invoices have a PDF document, which only a clerk may read, and lines listed under each invoice.

const clerk = ({ user }: AccessContext) => Boolean(user?.roles?.includes('clerk'))

const invoices = resource('invoices')
  .table('invoices')
  .fields({ id: f.integer().readOnly().dbDefault(), number: f.text(), pdf: f.file().accept(['application/pdf']).externalUrls().optional() })
  .primaryKey((r) => r.id)
  .access({ read: clerk, list: clerk, update: clerk })

const invoiceLines = resource('invoice_lines')
  .table('invoice_lines')
  .fields({ id: f.integer().readOnly().dbDefault().sortable(), invoiceId: f.relation('invoices').filterable(), description: f.text() })
  .primaryKey((r) => r.id)
  .access({ read: clerk, list: clerk })

export const invoicePdf = document(
  'pdf',
  <Document resource="invoices" title="Invoice {{number}}" filename="{{number}}.pdf" stored="pdf">
    <Page size="A4">
      <Text>Invoice <TextField source="number" /></Text>
      <ReferenceManyField reference="invoice_lines" target="invoiceId" sort={['id']}>
        <RecordsIterator>
          <Text><TextField source="description" /></Text>
        </RecordsIterator>
      </ReferenceManyField>
    </Page>
  </Document>,
)

const ddl = `
create table invoices (id integer generated always as identity primary key, number text not null, pdf text);
create table invoice_lines (id integer generated always as identity primary key, invoice_id integer not null references invoices, description text not null);
create index on invoice_lines (invoice_id);
insert into invoices (number) values ('INV-1');
insert into invoice_lines (invoice_id, description) values (1, 'Bike'), (1, 'Lock');
`

/** The app over an empty snapshot database, with `documents`, keeping its files in a fresh temp folder. */
export const createInvoicesApp = async (documents = [invoicePdf], renderers: DocumentRenderer[] = [renderer]) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-documents-'))
  const pg = await openSnapshotDb('empty')
  await pg.exec(ddl)
  const db = new Kysely<any>({ dialect: pg.dialect })
  const files = { providers: { private: localFiles({ dir }) }, secret: 'documents-test-secret' }
  const app = createAdmin({ resources: [invoices, invoiceLines], db, authenticate: testAuthenticator, files, documents, documentRenderers: renderers })
  return { app, db, close: async () => { await db.destroy(); await rm(dir, { recursive: true, force: true }) } }
}
