import type { SyncPeople, SyncUser } from './people-types'
import type { SyncConflict, SyncPush } from './push-types'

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

/** What `syncSource()` takes. */
export type SyncSourceOptions = {
  /** Its name in the app's config, jobs and history: letters, digits and `_`. */
  name: string
  /** Its name as people read it, such as `CRM`. Default its `name`. */
  label?: string
  /** Where its API is, which every path is under. */
  url: string
  /**
   * The headers of each request, such as its credentials: called for each one, so a token that changes is picked up.
   * `user` is whose change it sends, for a source that shows who changed a record only by who signed in.
   */
  headers?: (request: { user?: SyncUser }) => Record<string, string> | Promise<Record<string, string>>
  /** How often changes are asked for, such as `1 minute`: a whole part of a minute, an hour or a day. */
  every: string
  /** How long a request may take before the source counts as not working. Default `30 seconds`. */
  timeout?: string
  /** How far each poll reads back over the one before, for changes the source shows late. Default `2 minutes`. */
  overlap?: string
  /** The ids of the users who get a notification when it stops working, in an app with notifications. Default the app's admins. */
  tell?: () => readonly string[] | Promise<readonly string[]>
  /** What happens to a conflict of a resource that does not say. Default `ask`. */
  conflict?: SyncConflict
  /** How it lists its people. Without it every change is the app's there, and the source's here. */
  users?: SyncPeople
  /**
   * What each change sent adds to the source's record: `url` opens the change in the record's history here, for whoever
   * may read that. It names nobody, so who changed what stays here. The map may not read these fields.
   */
  stamp?: (change: { url: string }) => SyncRow
}

/** An outside system that resources are kept in step with. */
export type SyncSource = SyncSourceOptions & {
  /** Tells a source from the config's other exports. */
  readonly kind: 'sync-source'
  /** Its name as people read it. */
  label: string
}

/**
 * Where a field's value comes from: a path in the row (`emails.primary`), what a function makes of the row, or the
 * record of the related resource whose `matchBy` field holds the value.
 */
export type SyncRule =
  | string
  | ((row: SyncRow) => unknown)
  | {
      /** The path or the function the value comes from. */
      from: string | ((row: SyncRow) => unknown)
      /** The field of the related resource that holds the value. */
      matchBy?: string
      /** What a value changed here is in the source's row, for one a function makes or a relation holds. Without it such a field is not sent back. */
      to?: (value: any) => SyncRow
      /** What happens to a conflict of this field. Default the resource's. */
      conflict?: SyncConflict
    }

/** How a source lists the records of one resource, and how a row fills its fields. */
export type SyncSpec = {
  /** The list's path under the source's `url`. */
  path: string
  /** Where the rows are in the answer, such as `data.people`. */
  rows: string
  /** Where the answer has the cursor of the next page; without it pages go on from the last row. */
  cursor?: string
  /** Where the answer says whether more follows; without it a list ends at a page without a cursor, or, with none of those either, at its first empty page. */
  more?: string
  /**
   * The source pages only by a number of rows to skip. Such pages move when a record is deleted or changes place, so each
   * page starts at the last row of the one before, and one that lacks that row is asked for again further back. A page
   * holds two rows or more.
   */
  bySkip?: boolean
  /** The source's id of a record. */
  key: {
    /** Where a row has it. */
    from: string
    /** The field it is kept in, which needs a unique index. */
    into: string
  }
  /** Asks for every record, newest first, by something that never changes. */
  everything: (at: SyncPosition) => SyncAsk
  /** Asks for the records changed since, oldest first, by time and then id. */
  changed: (at: SyncPosition) => SyncAsk
  /** Asks for the records deleted since, oldest first; without it a delete is found when everything is read again. */
  deleted?: (at: SyncPosition) => SyncAsk
  /** How often everything is read again, to find records the source no longer lists. Default never. */
  recheck?: string
  /** The fields to fill; what it leaves out of the row is dropped. */
  map: Record<string, SyncRule>
  /** Asks for the records of these ids, read just before their changes are sent, so what others changed is seen first. */
  byKeys?: (keys: readonly string[]) => SyncAsk
  /** Where a row has when it was last changed, for whoever looks at a conflict. */
  changedAt?: string
  /** Where a row has the id of who changed it last (`users`): the first of these that has one. */
  changedBy?: readonly string[]
  /** How changes made here are sent back. Without it every field of the map is `readOnly()`. */
  push?: SyncPush
}

/** A resource's sync with its code: its source and how that lists its records. */
export type SyncDefinition = SyncSpec & {
  /** The system the records come from. */
  source: SyncSource
}

/** The sync a resource declares, as its model has it. */
export type SyncModel = {
  /** The source's name. */
  source: string
  /** The source's name as people read it. */
  label: string
  /** The field that holds the source's id. */
  key: string
  /** The fields it fills. */
  fields: string[]
  /** Those of them whose changes made here are sent back. */
  pushed: string[]
  /** Whether records made here are made in the source too. */
  creates: boolean
}
