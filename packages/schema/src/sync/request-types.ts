/** A row as the source sends it. */
export type SyncRow = Record<string, any>

/** The query of a read: values as they are, lists and objects in brackets (`where[0][type]=after`), `undefined` left out. */
export type SyncQuery = Record<string, unknown>

/** A whole request to the source, its path under the source's `url`. */
export type SyncRequest = {
  /** Its method, such as `POST`. */
  method: string
  /** Its path under the source's `url`. */
  path: string
  /** Its body, sent as JSON. */
  body?: unknown
  /** Headers beside the source's own. */
  headers?: Record<string, string>
}

/** What a read asks: the query of the list at `path`, or, for a source that takes its questions another way, such as a search by POST, the whole request. */
export type SyncAsk =
  | SyncQuery
  | {
      /** The whole request, in place of a query. */
      request: SyncRequest
    }

/** Where a read is: the moment it asks from, and what the page before it ended with. */
export type SyncPosition = {
  /** The moment changes are asked from, the overlap taken off. */
  since: Date
  /** The cursor the page before gave (`cursor`); none on the first page. */
  cursor?: string
  /** The last row of the page before, to page by time and id; none on the first page. */
  last?: SyncRow
  /** How many rows come before this page, for a source that pages only by number (`bySkip`). */
  skip: number
}
