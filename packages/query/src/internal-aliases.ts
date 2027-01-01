/** The alias of a row's place within its value in a per-value read, which `extraColumns` may not take. */
export const rankAlias = '__pb_rank'
/** The rows a picking lookup is read for, inside its grouped query: each field a pick groups by, under its own name. */
export const rowsAlias = '__pb_rows'
/** A picking lookup's value in its grouped query, apart from the fields it groups by, which may be named anything. */
export const pickedAlias = '__pb_picked'
/** The value rows are grouped by, when it is worked out beneath the grouping. */
export const groupedAlias = '__pb_grouped'
/** The page of rows a list reads before it reads their picking lookups. */
export const pageAlias = '__pb_page'
