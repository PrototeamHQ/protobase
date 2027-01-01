import { describe, expect, it } from 'vitest'
import { f } from './fields'
import { resource } from './resource'

const width = { accepts: ['image/*'], run: () => 1 }

const products = (fields: Record<string, ReturnType<typeof f.text> | ReturnType<typeof f.file> | ReturnType<typeof f.integer>>) =>
  resource('products').table('products').fields({ id: f.integer().readOnly(), ...fields }).primaryKey((r) => r.id)

describe('f.file()', () => {
  it('keeps its settings through any order of calls, and shows them in the model', () => {
    const image = f.file().optional().accept(['image/*']).maxSize('10 MB').readOnly().public()
    expect(image.meta).toMatchObject({ type: 'file', nullable: true, readOnly: true, file: { accept: ['image/*'], maxSize: 10_000_000, provider: 'public' } })

    const model = products({ image: f.file().accept(['image/*']).derive({ width }), width: f.integer().readOnly(), datasheet: f.file().storage('archive') }).toModel()
    expect(model.fields.image!.file).toEqual({ accept: ['image/*'], maxSize: 50_000_000, provider: 'private', derive: ['width'] })
    expect(model.fields.datasheet!.file).toEqual({ accept: [], maxSize: 50_000_000, provider: 'archive' })
    expect(model.fields.width!.file).toBeUndefined()
  })

  it('show the placeholder as a derived field, and the variants and original as written', () => {
    const card = { width: 640, height: 480, fit: 'cover' as const, format: 'webp' as const, quality: 75 }
    const photo = f.file().accept(['image/*']).placeholder('photo_placeholder').variants({ card }, { original: { width: 2560, format: 'webp' } })
    const model = products({ photo, photo_placeholder: f.text().readOnly() }).toModel()
    expect(model.fields.photo!.file).toEqual({
      accept: ['image/*'],
      maxSize: 50_000_000,
      provider: 'private',
      derive: ['photo_placeholder'],
      placeholder: 'photo_placeholder',
      variants: { card },
      original: { width: 2560, format: 'webp' },
    })
    const more = photo.variants({ thumb: { width: 96, height: 96, fit: 'cover', format: 'avif' } })
    expect(Object.keys(more.meta.file!.variants!)).toEqual(['card', 'thumb'])
  })

  it('show external URLs in the model only for a field that takes them', () => {
    const model = products({ photo: f.file().accept(['image/*']).externalUrls().public(), datasheet: f.file() }).toModel()
    expect(model.fields.photo!.file).toEqual({ accept: ['image/*'], maxSize: 50_000_000, provider: 'public', external: true })
    expect(model.fields.datasheet!.file!.external).toBeUndefined()
  })

  it('are signed on the screen with signature(), as a PNG', () => {
    const model = products({ signature: f.file().signature(), datasheet: f.file() }).toModel()
    expect(model.fields.signature!.file).toMatchObject({ accept: ['image/png'], signature: true })
    expect(model.fields.datasheet!.file!.signature).toBeUndefined()
    expect(() => f.file().signature().accept(['application/pdf'])).toThrow('takes no .accept()')
    expect(() => f.file().accept(['application/pdf']).signature()).toThrow('takes no .accept()')
    expect(() => f.file().signature().capture()).toThrow('use .signature() or .capture()')
    expect(() => f.file().capture().signature()).toThrow('use .signature() or .capture()')
  })

  it('open the rear camera with capture(), the front one when asked, and take only images', () => {
    const model = products({ meter: f.file().capture(), selfie: f.file().accept(['image/jpeg', 'application/pdf']).capture('user'), datasheet: f.file() }).toModel()
    expect(model.fields.meter!.file).toEqual({ accept: ['image/*'], maxSize: 50_000_000, provider: 'private', capture: 'environment' })
    expect(model.fields.selfie!.file).toMatchObject({ accept: ['image/jpeg'], capture: 'user' })
    expect(model.fields.datasheet!.file!.capture).toBeUndefined()
    expect(f.file().capture().accept(['image/png']).meta.file!.accept).toEqual(['image/png'])
    expect(() => f.file().capture().accept(['application/pdf'])).toThrow('"application/pdf" is not an image type')
    expect(() => f.file().capture().accept([])).toThrow('needs at least one image type, such as image/*')
    expect(f.file().accept([]).capture().meta.file!.accept).toEqual(['image/*'])
    expect(f.file().accept([]).meta.file!.accept).toEqual([])
  })

  it('refuse a placeholder field that is missing, writable, not text, or derived as well', () => {
    const photo = f.file().placeholder('photo_placeholder')
    expect(() => products({ photo }).toModel()).toThrow('derives "photo_placeholder", which is not a field')
    expect(() => products({ photo, photo_placeholder: f.text() }).toModel()).toThrow('which must be readOnly()')
    expect(() => products({ photo, photo_placeholder: f.integer().readOnly() }).toModel()).toThrow('which must be a text field')
    expect(() => products({ photo: photo.derive({ photo_placeholder: width }), photo_placeholder: f.text().readOnly() }).toModel()).toThrow('writes "photo_placeholder" twice')
  })

  it('show the type and size fields as derived fields', () => {
    const attachment = f.file().typeField('attachment_type').sizeField('attachment_size')
    const model = products({ attachment, attachment_type: f.text().readOnly(), attachment_size: f.integer().readOnly() }).toModel()
    expect(model.fields.attachment!.file).toEqual({
      accept: [],
      maxSize: 50_000_000,
      provider: 'private',
      derive: ['attachment_type', 'attachment_size'],
      typeField: 'attachment_type',
      sizeField: 'attachment_size',
    })
  })

  it('refuse a type or size field that is missing, writable, of the wrong type, or written twice', () => {
    expect(() => products({ attachment: f.file().typeField('attachment_type') }).toModel()).toThrow('derives "attachment_type", which is not a field')
    expect(() => products({ attachment: f.file().sizeField('attachment_size'), attachment_size: f.integer() }).toModel()).toThrow('which must be readOnly()')
    expect(() => products({ attachment: f.file().typeField('attachment_type'), attachment_type: f.integer().readOnly() }).toModel()).toThrow('has "attachment_type" as its type, which must be a text field')
    expect(() => products({ attachment: f.file().sizeField('attachment_size'), attachment_size: f.text().readOnly() }).toModel()).toThrow('which must be an integer or bigint field')
    expect(() => products({ attachment: f.file().typeField('meta').sizeField('meta'), meta: f.text().readOnly() }).toModel()).toThrow('writes "meta" twice')
    expect(() => products({ front: f.file().typeField('file_type'), back: f.file().typeField('file_type'), file_type: f.text().readOnly() }).toModel()).toThrow('file fields "front" and "back" both write "file_type"')
  })

  it('stores text and refuses anything else', () => {
    expect(f.file().schema.safeParse('private:acme/a.png?name=a.png&size=1').success).toBe(true)
    expect(f.file().schema.safeParse('').success).toBe(false)
    expect(f.file().schema.safeParse({ uri: 'x' }).success).toBe(false)
  })

  it('refuse derived fields that are missing, writable or files', () => {
    expect(() => products({ image: f.file().derive({ width }) }).toModel()).toThrow('file field "image" derives "width", which is not a field')
    expect(() => products({ image: f.file().derive({ width }), width: f.integer() }).toModel()).toThrow('which must be readOnly()')
    expect(() => products({ image: f.file().derive({ thumb: width }), thumb: f.file().readOnly() }).toModel()).toThrow('which is a file field')
  })

  it('refuse filters, sorts and keys on a file', () => {
    expect(() => products({ image: f.file().filterable() }).toModel()).toThrow('file field "image" cannot be filterable')
    expect(() => resource('p').table('p').fields({ image: f.file() }).primaryKey((r) => r.image).toModel()).toThrow('cannot be a key')
  })
})
