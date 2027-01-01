import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Kysely, type Dialect } from 'kysely'
import { f, resource, type FileProcessor, type ImageVariant } from '@protobase/schema'
import { createAdmin, type FileProvider, type FilesOptions } from '@protobase/server'
import { createFileCleanup, localFiles } from '@protobase/server/internal'
import { testAuthenticator } from '../../../../test-support/server'
import { openSnapshotDb } from '../../../../test-support/sql-snapshot'

export type ProductOptions = {
  derive?: Record<string, FileProcessor>
  accept?: string[]
  /** The image's ThumbHash goes to `imagePlaceholder`. */
  placeholder?: boolean
  variants?: Record<string, ImageVariant>
  original?: ImageVariant
  /** The image may also be an https URL of a file elsewhere. */
  external?: boolean
  /** The image's type goes to `imageType` and its size to `imageSize`, columns only this option adds. */
  typeAndSize?: boolean
}

const productImage = ({ derive = {}, accept = ['image/*'], placeholder, variants, original, external, typeAndSize }: ProductOptions) => {
  const accepted = f.file().accept(accept).maxSize('64 KB').optional().derive(derive)
  const typed = typeAndSize ? accepted.typeField('imageType').sizeField('imageSize') : accepted
  const image = external ? typed.externalUrls() : typed
  const placed = placeholder ? image.placeholder('imagePlaceholder') : image
  return variants ? placed.variants(variants, original && { original }) : placed
}

export const products = (options: ProductOptions = {}) =>
  resource('products')
    .table('products')
    .fields({
      id: f.integer().readOnly().dbDefault(),
      organizationId: f.relation('organizations'),
      name: f.text(),
      image: productImage(options),
      imagePlaceholder: f.text().readOnly().optional(),
      imageWidth: f.integer().readOnly().optional(),
      imageRatio: f.decimal({ precision: 8, scale: 4 }).readOnly().optional(),
      datasheet: f.file().accept(['application/pdf']).optional(),
      deletedAt: f.timestamp().readOnly().optional(),
      ...(options.typeAndSize && { imageType: f.text().readOnly().optional(), imageSize: f.bigint().readOnly().optional() }),
    })
    .primaryKey((r) => r.id)
    .tenant((r) => r.organizationId)
    .softDelete((r) => r.deletedAt)

/** No tenant and no soft delete: deleting a row removes it. */
export const avatars = resource('avatars')
  .table('avatars')
  .fields({ id: f.integer().readOnly().dbDefault(), name: f.text(), picture: f.file().accept(['image/*']).public().optional() })
  .primaryKey((r) => r.id)

const ddl = `
create table products (
  id integer generated always as identity primary key, organization_id integer not null, name text not null,
  image text, image_placeholder text, image_width integer, image_ratio numeric(8,4), datasheet text, deleted_at timestamptz
);
create index on products (organization_id);
create table avatars (id integer generated always as identity primary key, name text not null, picture text);
`

/** A database for the fixture: a snapshot database unless a test passes another, as files-images.postgres.test.ts does. */
export type FilesDatabase = { exec: (sql: string) => Promise<unknown>; dialect: Dialect }

/**
 * An admin with products and avatars over `database`, by default an empty snapshot database, keeping files in a fresh
 * temp folder unless `providers` says otherwise.
 */
export const createFilesFixture = async (
  options: ProductOptions & { providers?: Record<string, FileProvider>; trustedHosts?: string[]; types?: Record<string, string[]>; database?: () => Promise<FilesDatabase> } = {},
) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-files-'))
  const pg = await (options.database ?? (() => openSnapshotDb('empty')))()
  await pg.exec(options.typeAndSize ? `${ddl}alter table products add column image_type text, add column image_size bigint;\n` : ddl)
  const db = new Kysely<any>({ dialect: pg.dialect })
  const files: FilesOptions = {
    providers: options.providers ?? { private: localFiles({ dir: path.join(dir, 'private') }), public: localFiles({ dir: path.join(dir, 'public'), public: true }) },
    secret: 'files-test-secret',
    ...(options.trustedHosts && { trustedHosts: options.trustedHosts }),
    ...(options.types && { types: options.types }),
  }
  const resources = [products(options), avatars]
  const app = await createAdmin({ resources, db, authenticate: testAuthenticator, files })
  const cleanup = createFileCleanup({ resources, db, files })!
  // Every object a provider holds, scheduled deletes left out
  const stored = async (provider: 'private' | 'public') => {
    const names = await readdir(path.join(dir, provider), { recursive: true }).catch(() => [] as string[])
    return names.filter((name) => /\.[a-z0-9]+$/.test(name) && !name.startsWith('.')).map((name) => name.split(path.sep).join('/')).sort()
  }
  const scheduled = async (provider: 'private' | 'public') => (await files.providers![provider]!.store.list('.cleanup/')).length
  return { app, db, pg, files, cleanup, stored, scheduled, close: async () => { await db.destroy(); await rm(dir, { recursive: true, force: true }) } }
}
