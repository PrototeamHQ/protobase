// Bun's class, which Better Auth's `database` option names and an app has no types of: unresolved, it would make the whole
// option `any`. Protobase's store is Postgres, so nothing is one.
export type Database = never
