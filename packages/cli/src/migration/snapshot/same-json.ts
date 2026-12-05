// Postgres's jsonb keeps an object's keys in an order of its own, so a model read back from the database's record
// compares by content rather than by its text.

const sorted = (_key: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : value

/** Whether `a` and `b` hold the same JSON, whatever the order of their objects' keys. */
export const sameJson = (a: unknown, b: unknown) => JSON.stringify(a, sorted) === JSON.stringify(b, sorted)
