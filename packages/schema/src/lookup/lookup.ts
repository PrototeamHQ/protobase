/**
 * The record a lookup field reads and the field it shows (`.lookup()`). Without `from` the record is the one this
 * record's relation `via` points at (belongs to); with `from` it is the one record of `from` whose relation `via` points
 * at this record (has one). With `through`, `filter`, `prefer` or `sort` too, it is one of the records of `from` whose
 * `via` holds this record's `through`, picked by them (picks one). See
 * [Lookups](docs/website/src/content/docs/reference/data-config.mdx#lookups).
 */
export type Lookup = {
  /** The relation of one column it goes through: this resource's own, or `from`'s that points at this resource. */
  via: string
  /** The resource holding, for each record, at most one record whose `via` points at it; omitted for this resource's own relation. */
  from?: string
  /** The field of the linked record it shows. */
  field: string
  /** With `from`: this record's field that `via` holds; this record's key when omitted. */
  through?: string
  /**
   * With `from`: the records of `from` it picks among, as a list's filter (AIP-160). `{{name}}` stands for this record's
   * field `name`, and `related()` reads another resource as the caller lists it.
   */
  filter?: string
  /** With `from`: filters, as `filter` is written, tried in order: a record that holds an earlier one is picked first. */
  prefer?: string[]
  /** With `from`: the order it picks in after `prefer`, as a list's sort (`'linked_at asc'`); the key of `from` breaks ties. */
  sort?: string[]
  /** When the value is worked out: `read`, by every read, the only one there is for now. */
  store?: 'read'
}

/** Whether the lookup picks one of many records of `from` (`through`, `filter`, `prefer` or `sort`), rather than reading the one there is. */
export const picksOne = (lookup: Lookup) =>
  lookup.from !== undefined && (lookup.through !== undefined || lookup.filter !== undefined || lookup.prefer !== undefined || lookup.sort !== undefined)
