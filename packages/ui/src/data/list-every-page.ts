import type { Client, ListParams, RecordPhotos, RelatedLabels } from '@protobase/client'

type Row = Record<string, unknown>

/** Every record a list finds, with the names and photos of all of them when asked for: its pages put together. */
export type EveryPage = { items: Row[]; labels?: RelatedLabels; photos?: RecordPhotos }

const mergedLabels = (pages: readonly EveryPage[]): RelatedLabels | undefined => {
  const names = [...new Set(pages.flatMap((page) => Object.keys(page.labels ?? {})))]
  if (names.length === 0) return
  return Object.fromEntries(names.map((name) => [name, Object.assign({}, ...pages.map((page) => page.labels?.[name] ?? {})) as Record<string, string>]))
}

const mergedPhotos = (pages: readonly EveryPage[]): RecordPhotos | undefined => {
  const photos = pages.flatMap((page) => (page.photos ? [page.photos] : []))
  return photos.length === 0 ? undefined : Object.assign({}, ...photos)
}

/**
 * Every page of a list, one after another, each the next of the one before by its token and as large as `pageSize`,
 * until the last: one request per page of the result, never one per record.
 */
export const listEveryPage = async (client: Client, resource: string, params: Omit<ListParams, 'pageToken'>): Promise<EveryPage> => {
  const pages: EveryPage[] = []
  let token = ''
  do {
    const page = await client.list(resource, { ...params, ...(token && { pageToken: token }) })
    pages.push(page)
    token = page.nextPageToken
  } while (token !== '')
  const labels = mergedLabels(pages)
  const photos = mergedPhotos(pages)
  return { items: pages.flatMap((page) => page.items), ...(labels && { labels }), ...(photos && { photos }) }
}
