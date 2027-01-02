import { filesPath } from '@protobase/schema/internal'
import type { PublicForm, RecordPhotos, StoredFile } from './types'

const isPath = (url: string) => url.startsWith('/') && !url.startsWith('//')

type FileAtPath = { uri: string; url: string; variants?: Record<string, { url: string }> }

// A file field's value whose download URL is a path on the origin of the API that served it.
const isFileAtPath = (value: unknown): value is FileAtPath => {
  if (typeof value !== 'object' || value === null) return false
  const { uri, url } = value as { uri?: unknown; url?: unknown }
  return typeof uri === 'string' && typeof url === 'string' && isPath(url)
}

/** The origin of an absolute `baseUrl`; `undefined` for a path on the page's own origin. */
export const originOf = (baseUrl: string | undefined) => (baseUrl !== undefined && URL.canParse(baseUrl) ? new URL(baseUrl).origin : undefined)

const fromOrigin = (file: FileAtPath, origin: string): FileAtPath => ({
  ...file,
  url: `${origin}${file.url}`,
  ...(file.variants && {
    variants: Object.fromEntries(Object.entries(file.variants).map(([name, variant]) => [name, isPath(variant.url) ? { ...variant, url: `${origin}${variant.url}` } : variant])),
  }),
})

/**
 * Makes each file of a record download from `origin`, its variants too: the API answers a file's URL as a path on its
 * own origin, which a page on another origin, or code outside a page, cannot follow. Without an origin the record is
 * returned as it is.
 */
export const withFileOrigin = <T>(record: T, origin: string | undefined): T => {
  if (origin === undefined || typeof record !== 'object' || record === null) return record
  return Object.fromEntries(Object.entries(record).map(([name, value]) => [name, isFileAtPath(value) ? fromOrigin(value, origin) : value])) as T
}

/** Each record's photos, by key, every file downloading from `origin`, as `withFileOrigin` makes a record's. */
export const photosWithOrigin = (photos: RecordPhotos, origin: string | undefined): RecordPhotos =>
  origin === undefined ? photos : Object.fromEntries(Object.entries(photos).map(([key, files]) => [key, files.map((file) => (isFileAtPath(file) ? fromOrigin(file, origin) : file) as StoredFile)]))

// The links of a layout to files the API serves, which it writes as paths too; any other path is a page of the app, on
// the page's own origin
const linksWithOrigin = <T>(layout: T, origin: string, files: string): T => {
  if (Array.isArray(layout)) return layout.map((each) => linksWithOrigin(each, origin, files)) as T
  if (typeof layout !== 'object' || layout === null) return layout
  return Object.fromEntries(Object.entries(layout).map(([name, value]) => [name, (name === 'href' || name === 'src') && typeof value === 'string' && value.startsWith(`${files}/`) ? `${origin}${value}` : linksWithOrigin(value, origin, files)])) as T
}

/** A form with every file it links, in its answers and its layout alike, downloading from the API at `systemUrl` when that is on an origin of its own. */
export const formWithOrigin = (form: PublicForm, systemUrl: string): PublicForm => {
  const origin = originOf(systemUrl)
  if (origin === undefined) return form
  const files = filesPath(new URL(systemUrl).pathname.replace(/\/$/, ''))
  return {
    ...form,
    view: linksWithOrigin(form.view, origin, files),
    ...(form.submission && { submission: { ...form.submission, answers: withFileOrigin(form.submission.answers, origin) } }),
  }
}

/**
 * The link of a stored file, or of its variant by that name when it has one (`fileUrl(listing.photo, 'card')`); the
 * file's own link otherwise, and `undefined` for a missing file or one without a link.
 */
export const fileUrl = (file: StoredFile, variant?: string) => {
  if ('missing' in file) return undefined
  return (variant === undefined ? undefined : file.variants?.[variant]?.url) ?? file.url
}
